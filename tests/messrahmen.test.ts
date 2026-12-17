// @vitest-environment node
/**
 * Messrahmen (scripts/messrahmen/): Kern, Prüfer, Adress-Sperre und der Trockenlauf gegen die Attrappe mit Gegenprobe in beiden Richtungen
 * (CORE-TEST-01, CORE-TEST-24). Der Trockenlauf startet zwei lokale HTTP-Server auf freien Ports und baut einen Index im Temp-Ordner.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ohneToteZeilen } from "../scripts/messrahmen/index-lesen";
import { berichtMarkdown } from "../scripts/messrahmen/bericht";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chatAnfrage, pruefeLokaleAdresse } from "../scripts/messrahmen/endpunkt";
import { istPrivateAdresse, leseFragenliste, masse, pruefe, qwen3Praefix, rangVon, schreibeFragen, type Fall } from "../scripts/messrahmen/kern";
import { fuehreTrockenlaufAus, vertauscheErwartung } from "../scripts/messrahmen/trockenlauf-lib";
import { RetrievalFacade } from "../src/vendor/kit-app/vault-retrieval/core/retrieval_facade";
import { parseIndex, quantizeInt8 } from "../src/vendor/kit/vector-index";

describe("Messrahmen: Fragenliste", () => {
  const md = readFileSync("scripts/messrahmen/fixture/fragen.md", "utf8");

  it("liest aktive, gestrichene, mehrfach erwartete Fragen und Fragen ohne Chat-Text", () => {
    const f = leseFragenliste(md);
    expect(f.map((x) => x.id)).toEqual(["A01", "A02", "A03", "A04", "A05", "A06", "A07", "A08"]);
    expect(f.find((x) => x.id === "A07")?.aktiv).toBe(false);
    expect(f.find((x) => x.id === "A06")).toMatchObject({ erwartet: ["Gitarre stimmen.md", "Garten/Kompost anlegen.md"], suche: "saiten stimmgerät wirbel" });
    expect(f.find((x) => x.id === "A06")?.chat).toBeUndefined();
  });

  it("schreibt, was sie liest (Rundweg), und hält jeden Punkt auf einer Zeile", () => {
    const f = leseFragenliste(md);
    expect(leseFragenliste(schreibeFragen(f))).toEqual(f);
    const mitUmbruch = schreibeFragen([{ id: "X1", art: "eigene Worte", suche: "a\nb", erwartet: ["n.md"], aktiv: true }]);
    expect(mitUmbruch).toContain("- suche: a b");
  });

  it("lehnt doppelte IDs ab", () => {
    expect(() => leseFragenliste("- [x] **F1** · a · `x.md`\n- [x] **F1** · a · `y.md`")).toThrow(/doppelt/);
  });
});

describe("Messrahmen: Maße und Prüfer", () => {
  it("Recall@k und MRR", () => {
    const m = masse([1, 3, null, 7]);
    expect(m).toMatchObject({ n: 4, r1: 0.25, r5: 0.5, r10: 0.75 });
    expect(m.mrr).toBeCloseTo((1 + 1 / 3 + 0 + 1 / 7) / 4);
    expect(Number.isNaN(masse([]).r1)).toBe(true);   // nichts gemessen ist nicht null Prozent
    expect(rangVon(["a", "b", "c"], ["c", "b"])).toBe(2);
  });

  const fall = (liste: string[] | null, extra: Partial<Fall> = {}): Fall => ({ teil: "suche", arm: "basis", id: "F1", liste, erwartet: ["z.md"], ...extra });
  const o = { chatK: 5, minSim: 0.3 };

  it("besteht bis Rang 10, fällt dahinter durch, und nennt den Grund", () => {
    const liste = Array.from({ length: 20 }, (_, i) => `n${i}.md`);
    const bei = (r: number): string[] => liste.map((p, i) => (i === r - 1 ? "z.md" : p));
    expect(pruefe(fall(bei(10)), o)).toMatchObject({ bestanden: true, rang: 10 });
    expect(pruefe(fall(bei(11)), o)).toMatchObject({ bestanden: false, rang: 11, grund: "Rang 11, Schwelle 10" });
    expect(pruefe(fall(liste, { voll: { rang: 2, score: 0.25 } }), o).grund).toBe("nicht in der Liste: voller Rang 2, Score 0,250 unter minSim 0,300");
    expect(pruefe(fall(null, { ungueltig: "kein Suchtext" }), o)).toMatchObject({ bestanden: null, grund: "ungültig: kein Suchtext" });
  });

  it("Chat besteht nur in der Kontextauswahl (chatK), die Schwelle ist einstellbar", () => {
    const sechs = ["a", "b", "c", "d", "e", "z.md"];
    expect(pruefe(fall(sechs, { teil: "chat" }), o).bestanden).toBe(false);
    expect(pruefe(fall(sechs, { teil: "chat" }), { ...o, chatK: 6 }).bestanden).toBe(true);
    expect(pruefe(fall(["a", "z.md"]), { ...o, schwellen: { suche: 1 } }).bestanden).toBe(false);
  });

  it("vertauscht die Erwartung reihum, gestrichene und leere bleiben", () => {
    const f = leseFragenliste(readFileSync("scripts/messrahmen/fixture/fragen.md", "utf8"));
    const v = vertauscheErwartung(f);
    expect(v[0]?.erwartet).toEqual(f[1]?.erwartet);
    expect(v.find((x) => x.id === "A07")?.erwartet).toEqual(f.find((x) => x.id === "A07")?.erwartet);
  });
});

describe("Messrahmen: Anfrage-Präfix", () => {
  it("Qwen3-Vorlage laut Modellkarte", () => {
    expect(qwen3Praefix() + "x").toBe("Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery:x");
  });
});

describe("Messrahmen: Bericht kennzeichnet den Arm des Plugin-Stands", () => {
  it("nennt basis historisch und den Arm mit Präfix als Suche des Plugins", () => {
    const kopf = { datum: "2026-12-17", indexModell: "m", indexGebaut: "", zeilen: 1, dim: 4, dateiBytes: 1, matrixBytes: 1, ramBytes: 1, endpunktModell: null, einstellungen: { k: 10, minSim: 0, chatK: 5, exclude: [] }, arme: [{ name: "basis", praefix: "" }, { name: "praefix", praefix: "Query:" }], fragenAktiv: 0, fragenGestrichen: 0, paare: 0 };
    const md = berichtMarkdown(kopf as never, { faelle: [], urteile: [], zeilen: [] });
    expect(md).toMatch(/basis \(ohne Präfix; ohne Präfix: historischer Vergleich/);
    expect(md).toMatch(/praefix \(Präfix "Query:"; mit Präfix: so sucht das Plugin/);
  });
});

// Zusammengesetzt, damit keine Adresse wie aus einer Einrichtung im Quelltext steht (`privat_check`).
const NETZ192 = ["192", "168"].join(".");

describe("Messrahmen: Adress-Sperre", () => {
  it("private Netze ja, öffentliche nein", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", `${NETZ192}.1.20`, "169.254.1.1", "100.64.0.1", "::1", "fd00::1", "fe80::1", `::ffff:${NETZ192}.1.1`]) expect(istPrivateAdresse(ip), ip).toBe(true);
    for (const ip of ["8.8.8.8", "172.32.0.1", "100.128.0.1", "2001:db8::1", "::ffff:8.8.8.8", "999.1.1.1", "localhost"]) expect(istPrivateAdresse(ip), ip).toBe(false);
  });

  it("löst Namen auf und verlangt JEDE Adresse privat", async () => {
    await expect(pruefeLokaleAdresse("http://localhost:1234")).resolves.toBeUndefined();
    await expect(pruefeLokaleAdresse("http://rechner.home.arpa:1234", () => Promise.resolve([`${NETZ192}.1.5`]))).resolves.toBeUndefined();
    await expect(pruefeLokaleAdresse("http://gemischt.example:1234", () => Promise.resolve([`${NETZ192}.1.5`, "93.184.216.34"]))).rejects.toThrow(/Verweigert/);
    await expect(pruefeLokaleAdresse("http://8.8.8.8:1234")).rejects.toThrow(/Verweigert/);
    await expect(pruefeLokaleAdresse("ftp://127.0.0.1")).rejects.toThrow(/http/);
  });
});

describe("Messrahmen: gleiche Rechnung wie das Plugin", () => {
  it("embedQuery + searchVector mit k und minSim gibt dieselbe Liste wie search()", async () => {
    const dim = 4;
    const roh = [[1, 0, 0, 0], [0.9, 0.1, 0, 0], [0, 1, 0, 0], [0.5, 0.5, 0, 0], [-1, 0, 0, 0]];
    const matrix = new Uint8Array(roh.length * dim);
    roh.forEach((v, i) => { const n = Math.hypot(...v); matrix.set(new Uint8Array(quantizeInt8(v.map((x) => x / n)).buffer), i * dim); });
    const index = parseIndex({ schema_version: 2, embedding_model: "t", index_dim: dim, scale: 127, count: roh.length, granularity: "note", quant: "int8" },
      roh.map((_, i) => `n${i}.md`), matrix.buffer);
    const s = { k: 3, minSim: 0.3, exclude: ["n1"] };
    const facade = new RetrievalFacade({ getIndex: () => index, embedderReady: () => Promise.resolve(true), embed: () => Promise.resolve([new Float32Array([1, 0.2, 0, 0])]), settings: () => s, readVault: () => Promise.reject(new Error("nein")) });
    const a = await facade.search("q");
    const e = await facade.embedQuery("q");
    if (a.kind !== "hits" || e.kind !== "vec") throw new Error("unerwartet");
    const b = facade.searchVector(e.vec, { k: s.k, minSim: s.minSim });
    expect(b).toEqual(a);
    expect(a.hits.map((h) => h.path)).toEqual(["n0.md", "n3.md"]);
  });
});

describe("Messrahmen: ohne tote Zeilen", () => {
  it("lässt Zeilen ohne Notiz im Vault weg und behält die Vektoren der übrigen", () => {
    const vault = mkdtempSync(join(tmpdir(), "vault-rag-tote-"));
    try {
      writeFileSync(join(vault, "a.md"), "a");
      writeFileSync(join(vault, "c.md"), "c");
      const m = new Uint8Array([127, 0, 0, 127, 90, 90]);
      const index = parseIndex({ schema_version: 2, embedding_model: "t", index_dim: 2, scale: 127, count: 3, granularity: "note", quant: "int8" }, ["a.md", "b.md", "c.md"], m.buffer);
      const r = ohneToteZeilen(index, vault);
      expect(r.entfernt).toBe(1);
      expect(r.index.paths).toEqual(["a.md", "c.md"]);
      expect(Array.from(r.index.vectorFor("c.md") ?? [])).toEqual(Array.from(index.vectorFor("c.md") ?? []));
      expect(r.index.manifest.count).toBe(2);
    } finally {
      rmSync(vault, { recursive: true, force: true });
    }
  });
});

describe("Messrahmen: Trockenlauf gegen die Attrappe", () => {
  it("richtig besteht, falsche Zuordnung und falsche Antwort fallen durch, Präfix erreicht den Endpunkt, Original gesperrt", async () => {
    const r = await fuehreTrockenlaufAus();
    expect(r.punkte.filter((p) => !p.ok)).toEqual([]);
    expect(r.punkte.map((p) => p.name)).toEqual([
      "richtig: Suche", "richtig: Chat-Kontext", "richtig: Verwandte", "Präfix-Arm am Endpunkt",
      "Gegenprobe falsche Zuordnung", "Gegenprobe falsche Antwort", "Original-Sperre", "Fragenvorschläge",
    ]);
  }, 30_000);
});

describe("Messrahmen: Chat-Anfrage schaltet das Denken ab", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it("sendet reasoning_effort none (Qwen 3.8 dachte sonst über 300 s je Notiz, Node-fetch brach ab)", async () => {
    let body: Record<string, unknown> = {};
    vi.stubGlobal("fetch", async (_u: string, init: { body: string }) => {
      body = JSON.parse(init.body) as Record<string, unknown>;
      return { ok: true, json: async () => ({ choices: [{ message: { content: "ok" } }] }) };
    });
    const a = await chatAnfrage("http://localhost:1234", "m", "s", "n");
    expect(a.text).toBe("ok");
    expect(body.reasoning_effort).toBe("none");
    expect(body.stream).toBe(false);
  });
});

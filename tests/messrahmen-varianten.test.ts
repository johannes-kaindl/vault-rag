// @vitest-environment node
/**
 * Dokument-Varianten des Messrahmens, ohne Modell: das Einbetten ist eine injizierte Funktion. Jede Variante hat eine Gegenprobe im selben
 * Test: dieselbe Erwartung gegen die Basis (roh, Mittel, 256) schlägt fehl; ohne die Variante wäre der Test also rot.
 */
import { appendFileSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { baueFixtureIndex, hashEmbedding } from "../scripts/messrahmen/attrappe-lib";
import { ladeIndexKopie } from "../scripts/messrahmen/index-lesen";
import { leseFragenliste } from "../scripts/messrahmen/kern";
import { baueVariantenIndex, einbettTexte, fuehreVariantenAus, mitSpeicher, ueberschriftenPfade, VARIANTEN, variantenAusArgument, type Notiz, type VektorSpeicher } from "../scripts/messrahmen/varianten-lib";
import { dateiSpeicher } from "../scripts/messrahmen/vektor-speicher";
import { toIndexVector } from "../src/vendor/kit/embed-vector";
import type { Embedder } from "../src/vendor/kit/embeddings-client";
import { Retriever } from "../src/vendor/kit/vector-index";

const variante = (name: string) => variantenAusArgument(name)[0]!;
const BASIS = variante("roh-mittel-256");

/** Einheitsvektor aus Gewichten je Stelle (4096 wie das Modell). */
function einheit(stellen: Record<number, number>): Float32Array {
  const v = new Float32Array(4096);
  for (const [i, x] of Object.entries(stellen)) v[Number(i)] = x;
  const n = Math.hypot(...Object.values(stellen)) || 1;
  return v.map((x) => x / n);
}
/** Attrappen-Embedder aus einer Funktion je Text; zählt die Texte, die bei ihm ankommen. */
function einbetter(f: (text: string) => Float32Array): Embedder & { gesehen: string[] } {
  const gesehen: string[] = [];
  return { gesehen, embed: (texte) => { gesehen.push(...texte); return Promise.resolve(texte.map(f)); } };
}
function imSpeicher(): VektorSpeicher {
  const m = new Map<string, Float32Array>();
  return { lies: (s) => m.get(s), schreibe: (e) => { for (const x of e) m.set(x.schluessel, x.vektor); } };
}

/** Rangfolge der Notizen (bester Eintrag je Pfad) für eine Anfrage unter einer Variante. */
async function rang(notizen: Notiz[], name: string, f: (t: string) => Float32Array, anfrage: string): Promise<string[]> {
  const index = await baueVariantenIndex(notizen, variante(name), einbetter(f), "t");
  const q = toIndexVector([f(anfrage)], index.dim);
  return [...new Set(new Retriever(index).search(q, { k: index.count, minSim: -1, exclude: [] }).map((h) => h.path))];
}

const fuell = (wort: string, n = 110): string => Array.from({ length: n }, () => wort).join(" ");

describe("Messrahmen: Varianten", () => {
  it("kennt 15 Varianten und lehnt unbekannte ab", () => {
    expect(VARIANTEN).toHaveLength(15);
    expect(new Set(VARIANTEN.map((v) => v.name)).size).toBe(15);
    expect(() => variantenAusArgument("roh-mittel-257")).toThrow(/unbekannte/);
  });

  it("Überschriftenpfad: Vorfahren ohne Geschwister, ohne die eigene Anfangszeile und ohne Codeblöcke", () => {
    const t = "# A\n\n## B\n\ntext\n\n```sh\n# kein Titel\n```\n\n## C\n\nmehr";
    const unter = ueberschriftenPfade(t);
    expect(unter(t.indexOf("mehr"))).toEqual(["A", "C"]);
    expect(unter(t.indexOf("## C"))).toEqual(["A"]);
    expect(unter(t.indexOf("```sh"))).toEqual(["A", "B"]);
  });

  it("pfad: ein Wort, das nur im Titel steht, findet die Notiz; roh findet sie nicht", async () => {
    const notizen = [{ pfad: "a.md", markdown: "stimmen und saiten" }, { pfad: "Ordner/Zebrahaltung.md", markdown: "---\nx: 1\n---\nfutter und stall" }];
    const f = (t: string) => hashEmbedding(t);
    expect(einbettTexte("Ordner/Zebrahaltung.md", notizen[1]!.markdown, "pfad")).toEqual(["Zebrahaltung\n\nfutter und stall"]);
    expect((await rang(notizen, "pfad-mittel-256", f, "zebrahaltung"))[0]).toBe("Ordner/Zebrahaltung.md");
    expect((await rang(notizen, "roh-mittel-256", f, "zebrahaltung"))[0]).toBe("a.md");
  });

  it("ganz: nur der ganze Text sieht zwei weit entfernte Wörter zusammen; das Chunk-Mittel nicht", async () => {
    const lang = `ALPHA ${fuell("eins")}\n\n## X\n\n${fuell("zwei")} OMEGA`;
    const notizen = [{ pfad: "a.md", markdown: "nichts" }, { pfad: "b.md", markdown: lang }];
    const f = (t: string) => einheit(t.includes("ALPHA") && t.includes("OMEGA") ? { 0: 1 } : t === "nichts" ? { 0: 0.2, 1: 1 } : { 2: 1 });
    expect(einbettTexte("b.md", lang, "roh").length).toBeGreaterThan(1);
    expect(einbettTexte("b.md", lang, "ganz")).toEqual([lang]);
    expect((await rang(notizen, "ganz-256", f, "ALPHA OMEGA"))[0]).toBe("b.md");
    expect((await rang(notizen, "roh-mittel-256", f, "ALPHA OMEGA"))[0]).toBe("a.md");
  });

  it("max: der passende Abschnitt zählt, das Mittel verwischt ihn", async () => {
    const teile = `## T\n\n${fuell("treffer")}\n\n${["b", "c", "d", "e"].map((w) => `## ${w}\n\n${fuell(`anderes${w}`, 75)}`).join("\n\n")}`;
    const notizen = [{ pfad: "a-halb.md", markdown: "halb" }, { pfad: "mehrteilig.md", markdown: teile }];
    const f = (t: string) => einheit(t.includes("treffer") ? { 0: 1 } : t === "halb" ? { 0: 1, 1: 1 } : { 2: 1 });
    expect((await rang(notizen, "roh-max-256", f, "treffer"))[0]).toBe("mehrteilig.md");
    expect((await rang(notizen, "roh-mittel-256", f, "treffer"))[0]).toBe("a-halb.md");
  });

  it.each([[512, 300, 256], [1024, 700, 512]])("%i Dimensionen: ein Unterschied an Stelle %i ist bei %i unsichtbar", async (dim, stelle, kleiner) => {
    const notizen = [{ pfad: "a.md", markdown: "falsch" }, { pfad: "b.md", markdown: "richtig" }];
    const f = (t: string) => einheit(t === "richtig" ? { 0: 1, [stelle]: 1 } : { 0: 1 });
    for (const text of ["roh-mittel", "roh-max", "pfad-mittel", "pfad-max", "ganz"]) {
      const g = (t: string) => f(t.split("\n").pop()!);
      expect((await rang(notizen, `${text}-${dim}`, g, "richtig"))[0], `${text}-${dim}`).toBe("b.md");
      expect((await rang(notizen, `${text}-${kleiner}`, g, "richtig"))[0], `${text}-${kleiner}`).toBe("a.md");
    }
  });

  it("lehnt ein Modell mit zu kurzen Vektoren ab, statt mit Nullen aufzufüllen", async () => {
    await expect(baueVariantenIndex([{ pfad: "a.md", markdown: "x" }], variante("roh-mittel-512"), einbetter(() => new Float32Array(384)), "t")).rejects.toThrow(/384/);
  });

  it("Messlauf je Variante: Suche, Chat und Verwandte; max legt je Notiz zusammen und paart die besten Chunks", async () => {
    // quelle hat einen Abschnitt, der zu ziel passt, und viel anderes; nah liegt dem Mittel von quelle am nächsten.
    const viel = ["b", "c", "d"].map((w) => `## ${w}\n\n${fuell(`anderes${w}`, 75)}`).join("\n\n");
    const notizen = [
      { pfad: "nah.md", markdown: "nah" },
      { pfad: "quelle.md", markdown: `## T\n\n${fuell("treffer")}\n\n${viel}` },
      { pfad: "ziel.md", markdown: `## T\n\n${fuell("treffer")}\n\n## u\n\n${fuell("fremd")}` },
    ];
    const f = (t: string) => einheit(t.includes("treffer") || t === "frage" ? { 0: 1 } : t.includes("fremd") ? { 3: 1 } : t === "nah" ? { 2: 1, 0: 0.1 } : { 2: 1 });
    const r = await fuehreVariantenAus({
      notizen, varianten: [BASIS, variante("roh-max-256")], modell: "t", embedder: mitSpeicher(einbetter(f), imSpeicher()),
      fragen: leseFragenliste("- [x] **F1** · a · `ziel.md`\n\t- suche: frage\n\t- chat: frage"), paare: [{ a: "quelle.md", b: "ziel.md" }],
      einstellungen: { k: 2, minSim: 0, exclude: [], chatK: 2 }, arme: [{ name: "basis", praefix: "" }],
    });
    const rangVon = (teil: string, arm: string) => r.urteile.find((u) => u.teil === teil && u.arm === arm)?.rang;
    expect(rangVon("verwandte", "roh-max-256/basis")).toBe(1);
    expect(rangVon("verwandte", "roh-mittel-256/basis")).toBe(2);
    // Chunk-Zeilen: die Liste nennt jede Notiz einmal, auch wenn mehrere ihrer Chunks treffen.
    for (const fall of r.faelle) expect(new Set(fall.liste).size, `${fall.teil} ${fall.arm}`).toBe(fall.liste!.length);
    expect(r.faelle.find((x) => x.teil === "suche" && x.arm === "roh-max-256/basis")?.liste).toEqual(["quelle.md", "ziel.md"]);
    expect(r.zeilen.map((z) => `${z.teil} ${z.arm}`)).toContain("chat roh-max-256/basis");
  });

  it("die Kontrolle roh-mittel-256 trifft den Index, den der Plugin-Weg baut, Zeile für Zeile", async () => {
    const vault = "scripts/messrahmen/fixture/vault";
    const tmp = mkdtempSync(join(tmpdir(), "vault-rag-varianten-"));
    try {
      const pfade = baueFixtureIndex(vault, join(tmp, "kopie"));
      const basis = (await ladeIndexKopie(join(tmp, "kopie"))).index;
      const eigen = await baueVariantenIndex(pfade.map((p) => ({ pfad: p, markdown: readFileSync(join(vault, p), "utf8") })), BASIS, einbetter((t) => hashEmbedding(t)), "t");
      expect(eigen.paths).toEqual(basis.paths);
      expect(eigen.vectors).toEqual(basis.vectors);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("Messrahmen: Vektor-Zwischenspeicher", () => {
  it("bettet Bekanntes nicht neu ein, hält 1024 Werte, übersteht einen Neustart und einen angeschnittenen Eintrag", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "vault-rag-speicher-"));
    const datei = join(tmp, "unter", "m.vec");
    try {
      const innen = einbetter((t) => einheit({ 0: t.length, 1: 1 }));
      const e1 = mitSpeicher(innen, dateiSpeicher(datei));
      const texte = Array.from({ length: 40 }, (_, i) => "x".repeat(i + 1));
      const erst = await e1.embed([...texte, texte[0]!]);
      expect(innen.gesehen).toHaveLength(40);
      expect(erst[0]!.length).toBe(1024);
      const ganz = statSync(datei).size;
      appendFileSync(datei, Buffer.alloc(100));   // Abbruch mitten im Schreiben
      const e2 = mitSpeicher(innen, dateiSpeicher(datei));
      expect(statSync(datei).size).toBe(ganz);
      expect(await e2.embed(texte)).toEqual(erst.slice(0, 40));
      expect(innen.gesehen).toHaveLength(40);
      await e2.embed(["neu"]);
      expect(dateiSpeicher(datei).anzahl()).toBe(41);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("eine Antwort mit fehlendem Vektor wird nicht gespeichert", async () => {
    const e = mitSpeicher({ embed: () => Promise.resolve([new Float32Array(4)]) }, imSpeicher());
    await expect(e.embed(["a", "b"])).rejects.toThrow(/1 Vektoren für 2/);
  });
});

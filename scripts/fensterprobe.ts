/**
 * Fensterprobe „Neuaufbau unvollständig“: acht Punkte F0 bis F7 in einer eigenen Zweitinstanz mit Wegwerf-Vault, ohne Modell.
 *
 * Eigener Treiber statt Sektion in `gui-smoke.ts`: er braucht 43 Notizen (die erste Gruppe von 32 gelingt, der Rest fällt aus) und einen Platzhalter-Endpunkt mit gesteuertem Ausfall,
 * beides trägt weder das Fixture-Vault noch der zentrale LLM-Stub (dessen Embedding-Route kennt nur Vektor und Pause).
 *
 * Aufruf unter dem CDP-Lock, aus dem Repo (die Instanz startet und beendet der Treiber selbst):
 *   npm run build && python3 ~/.claude/hooks/obsidian-cdp-lock.py acquire --label vault-rag --intent Fensterprobe --port <p> --exclusive focus --ttl 700 --warten 540 \
 *     && PILOT_ASAR=<obsidian-asar> npm run fensterprobe -- --port <p> [--plugin-dir <gebauter Stand>] [--bilder <ordner>]
 *
 * F1 läuft über die CLI (`obsidian-shell` im PATH oder `OBSIDIAN_SHELL`). Eingriff in den Prüfling, offengelegt: `maybeDrainPending` wird an der Instanz stillgelegt;
 * der 60-s-Zeitgeber verbrauchte sonst zu einem zufälligen Zeitpunkt die eine gelingende Anfrage des Platzhalters.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cwd } from "node:process";

import { Cdp, attachTo, beimAbbruch, bereiteInstanzVor, clearNotices, clickReal, notices, pollUntil, requireVisible, zweitinstanzStartargumente } from "../../../tools/obsidian-cdp/cdp";
import { createBilanz, parseArgs, runDriver } from "../../../tools/obsidian-cdp/bilanz";
import { beendeZweitinstanzMitHome, starteZweitinstanzMitHome, type ZweitinstanzMitHome } from "../../../tools/obsidian-cdp/zweitinstanz";
import { capture } from "../../../tools/obsidian-cdp/shot";
import { VAULT_RETRIEVAL_STRINGS_EN as EN } from "../src/vendor/kit-app/vault-retrieval/strings";

const ID = "vault-retrieval";
const A = "stub-embed";
const B = "stub-embed-b";   // der zweite Name trägt den Modellwechsel für den gehaltenen Lauf
const DIM = 256;

/** Platzhalter-Endpunkt (OpenAI-Form). Steuerwörter in einer Anfrage: "ausfall-nach-erster-gruppe" (die nächste Notiz-Anfrage gelingt, jede weitere 500), "ausfall-sofort" (jede 500). */
async function startPlatzhalter(): Promise<{ url: string; close: () => void }> {
  let budget = Infinity;
  const server = createServer((req, res) => {
    const send = (status: number, body: unknown): void => { res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", connection: "close" }); res.end(JSON.stringify(body)); };
    let raw = "";
    req.on("data", (c: Buffer) => { raw += c.toString(); });
    req.on("end", () => {
      if (req.method === "GET" && req.url === "/v1/models") return send(200, { object: "list", data: [A, B].map((id) => ({ id, object: "model" })) });
      if (req.method !== "POST" || req.url !== "/v1/embeddings") return send(404, { error: "not found" });
      const body = JSON.parse(raw) as { model: string; input: string | string[] };
      const input = [body.input].flat();
      const all = input.join("\n");
      if (all.includes("ausfall-nach-erster-gruppe")) budget = 1;
      if (all.includes("ausfall-sofort")) budget = 0;
      if (all.includes("Probenotiz")) {
        if (budget <= 0) return send(500, { error: "stub outage" });
        budget -= 1;
      }
      const vektor = (text: string): number[] => { const v = new Array<number>(DIM).fill(0); for (let i = 0; i < text.length; i++) v[(text.charCodeAt(i) * 31 + i) % DIM] += 1; const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };
      send(200, { object: "list", model: body.model, data: input.map((t, index) => ({ object: "embedding", index, embedding: vektor(t) })) });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const addr = server.address() as { port: number };
  return { url: `http://127.0.0.1:${addr.port}`, close: () => { server.close(); server.closeAllConnections(); } };
}

const PUNKTE = [
  "F0 Plugin geladen und Kontrolle: Neuaufbau mit gesundem Endpunkt schreibt, ohne Fenster",
  "F1 Lauf über das CLI (gehalten, 32 eingebettet): kein Fenster, index.bin unverändert",
  "F2 Lauf aus Obsidian (gehalten): das Fenster erscheint mit Zahl, fünf Pfaden und beiden Knöpfen",
  "F3 Vorgabe: Eingabetaste ohne weiteres Zutun schreibt nichts und behält den alten Index",
  "F4 Schließen mit Escape schreibt nichts",
  "F5 Knopf „Keep previous index“ schreibt nichts",
  "F6 Knopf „Write without them“ schreibt den Neuaufbau und merkt die Fehlenden vor",
  "F7 Totalausfall aus Obsidian: kein Fenster, Meldung, index.bin unverändert",
] as const;

const schlaf = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

runDriver(async () => {
  const args = parseArgs(process.argv.slice(2));
  const port = Number(args.value("port"));
  const pluginDir = args.value("plugin-dir") ?? cwd();
  const osh = process.env.OBSIDIAN_SHELL ?? "obsidian-shell";
  const bilder = args.value("bilder");
  if (!port) throw new Error("--port ist Pflicht");
  const bilanz = createBilanz({ punkte: PUNKTE });

  const platzhalter = await startPlatzhalter();
  const HELPER = platzhalter.url;
  const endpunkt = [{ url: HELPER, model: A }];
  const plan = {
    vault_files: Object.fromEntries(Array.from({ length: 43 }, (_, i) => [`viele/N${String(i).padStart(2, "0")}.md`, `Probenotiz Füllnotiz Nummer ${i} Zahl${i}\n`])),
    plugin_data: { embeddingEndpoints: endpunkt, chatEndpoints: endpunkt, mcpEnabled: false, integratorEnabled: false, exclude: [] },
  };
  const TOTAL = Object.keys(plan.vault_files).length;
  const root = mkdtempSync(join(realpathSync(tmpdir()), "fensterprobe-"));
  const vaultName = root.split("/").pop()!;
  const vault = join(root, vaultName);
  const pdir = join(vault, ".obsidian", "plugins", ID);
  mkdirSync(pdir, { recursive: true });
  for (const [rel, text] of Object.entries(plan.vault_files)) {
    mkdirSync(join(vault, rel, ".."), { recursive: true });
    writeFileSync(join(vault, rel), text);
  }
  for (const f of ["main.js", "manifest.json", "styles.css"]) if (existsSync(join(pluginDir, f))) copyFileSync(join(pluginDir, f), join(pdir, f));
  writeFileSync(join(pdir, "data.json"), JSON.stringify(plan.plugin_data, null, 2));
  writeFileSync(join(vault, ".obsidian", "community-plugins.json"), JSON.stringify([ID]));

  const sha = (p: string): string => (existsSync(p) ? createHash("sha256").update(readFileSync(p)).digest("hex").slice(0, 16) : "fehlt");
  const indexSha = (): string => sha(join(vault, "_vaultrag", "index.bin"));
  const bericht: Record<string, unknown> = {};

  let inst: ZweitinstanzMitHome | null = null;
  let cdp: Cdp | null = null;
  let fertig = false;
  const aufraeumen = async (): Promise<void> => {
    if (fertig) return;
    fertig = true;
    try { cdp?.close(); } catch { /* Verbindung schon zu */ }
    if (inst) bericht.beendet = await beendeZweitinstanzMitHome(inst);
    platzhalter.close();
    rmSync(root, { recursive: true, force: true });
  };
  beimAbbruch(aufraeumen);

  try {
    await schlaf(1000);
    const arm = async (wort: "ausfall-nach-erster-gruppe" | "ausfall-sofort"): Promise<void> => {
      const r = await fetch(`${HELPER}/v1/embeddings`, { method: "POST", body: JSON.stringify({ model: A, input: [wort] }) });
      if (!r.ok) throw new Error(`Platzhalter ließ sich nicht scharf stellen: ${r.status}`);
    };

    inst = starteZweitinstanzMitHome({
      port, profilBasis: join(root, "profil"), vaultName, vaultPfad: vault, frisch: true,
      startargumente: (profil) => {
        const datei = join(profil, "obsidian.json");
        const d = JSON.parse(readFileSync(datei, "utf8")) as Record<string, unknown>;
        d.cli = true;
        writeFileSync(datei, JSON.stringify(d));
        return zweitinstanzStartargumente({ profil, port, sprache: "en" });
      },
    });
    for (let i = 0; i < 60 && !cdp; i++) {
      await schlaf(1000);
      try { cdp = await attachTo("workspace", port, vaultName); } catch { /* Port noch nicht da */ }
    }
    if (!cdp) throw new Error("keine Verbindung zur Zweitinstanz");
    const c = cdp;
    await requireVisible(c);
    const bereit = await bereiteInstanzVor(c, { pluginIds: [ID], nurVault: vaultName, sprache: "en" });
    bericht.bereit = bereit;
    const P = `app.plugins.plugins['${ID}']`;
    const geladen = await pollUntil<boolean>(c, `return !!(${P} && ${P}.api);`, 30_000, 500);
    if (!geladen) throw new Error(`Plugin nicht geladen: ${bereit.hinweis}`);
    await c.evaluate(`${P}.maybeDrainPending = async () => {}; return true;`);

    const env = { ...process.env, HOME: inst.fremdesHome };
    const cli = (...a: string[]): Record<string, any> => JSON.parse(execFileSync(osh, ["run", "--timeout", "60", "--", `vault=${vaultName}`, ...a, "format=json"], { env }).toString().trim());
    const status = (): Record<string, any> => cli(`${ID}:status`).data.state;
    const warteLaufende = async (): Promise<void> => {
      for (let i = 0; i < 90; i++) {
        const läuft = await c.evaluate<boolean>(`return ${P}.api.status().reindexing === true;`);
        if (!läuft) return;
        await schlaf(1000);
      }
      throw new Error("Lauf endet nicht");
    };
    const modal = (): Promise<{ titel: string; zeilen: string[]; knoepfe: string[]; fokus: string; anzahl: number } | null> => c.evaluate(`
      const doks = [...new Set([document, typeof activeDocument !== "undefined" ? activeDocument : document])];
      const alle = doks.flatMap((d) => [...d.querySelectorAll(".modal-container .modal")]);
      const m = alle[alle.length - 1];
      if (!m) return null;
      const ae = m.ownerDocument.activeElement;
      return {
        anzahl: alle.length,
        titel: m.querySelector(".modal-title")?.textContent ?? "",
        zeilen: [...m.querySelectorAll(".modal-content p")].map((p) => p.textContent),
        knoepfe: [...m.querySelectorAll(".modal-button-container button")].map((b) => b.textContent + (b.className ? " [" + b.className + "]" : "")),
        fokus: ae ? ae.tagName + " " + (ae.className || "") + " " + JSON.stringify((ae.textContent || "").slice(0, 40)) + (m.contains(ae) ? " (im Dialog)" : " (außerhalb)") : "keins",
      };`);
    const knopf = (text: string): string => `[...document.querySelectorAll(".modal-container .modal-button-container button")].find((b) => b.textContent === ${JSON.stringify(text)})`;
    const taste = async (key: string, code: string, vk: number, text?: string): Promise<void> => {
      const k = { key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
      await c.send("Input.dispatchKeyEvent", { type: "keyDown", ...k, ...(text ? { text, unmodifiedText: text } : {}) });
      await c.send("Input.dispatchKeyEvent", { type: "keyUp", ...k });
    };
    const aufBefehl = async (): Promise<void> => {
      await clearNotices(c);
      const ok = await c.evaluate<boolean>(`return app.commands.executeCommandById('${ID}:reindex-vault');`);
      if (!ok) throw new Error("Befehl reindex-vault nicht ausführbar");
      await schlaf(1500);
      await warteLaufende();
    };
    const setzeModell = async (m: string): Promise<void> => {
      await c.evaluate(`const p = ${P}; p.settings.embeddingEndpoints = p.settings.embeddingEndpoints.map((e) => ({ ...e, model: ${JSON.stringify(m)} })); await p.saveSettings(); await p.resolveAndReconnectEmbedder(); return true;`);
      await schlaf(1000);
      const jetzt = await c.evaluate<string>(`return ${P}.embeddingModelInUse;`);
      if (jetzt !== m) throw new Error(`Modellwechsel griff nicht: ${jetzt}`);
    };
    const gehaltenMitFenster = async (): Promise<{ vorher: string; fenster: Awaited<ReturnType<typeof modal>> }> => {
      const vorher = indexSha();
      await arm("ausfall-nach-erster-gruppe");
      await aufBefehl();
      let fenster = null as Awaited<ReturnType<typeof modal>>;
      for (let i = 0; i < 20 && !fenster; i++) { fenster = await modal(); if (!fenster) await schlaf(500); }
      return { vorher, fenster };
    };
    const wegMitFenstern = async (): Promise<void> => {
      for (let i = 0; i < 3 && (await modal()); i++) { await taste("Escape", "Escape", 27); await schlaf(700); }
    };
    const bild = async (name: string): Promise<void> => { if (bilder) { mkdirSync(bilder, { recursive: true }); writeFileSync(join(bilder, `${name}.png`), await capture(c, undefined, 1, { sichtbarPruefen: false })); } };

    await bilanz.punkt(PUNKTE[0], async () => {
      await aufBefehl();
      await schlaf(3000);
      const m = await modal();
      const s = status();
      bericht.status_kontrolle = s;
      bilanz.record(PUNKTE[0], m === null && s.last_reindex === "ok" && s.note_count === TOTAL && indexSha() !== "fehlt", `Obsidian ${bereit.version}; last_reindex ${s.last_reindex}, ${s.note_count} Notizen, Fenster ${m ? m.titel : "keins"}`);
    });

    await bilanz.punkt(PUNKTE[1], async () => {
      await setzeModell(B);
      const vorher = indexSha();
      await arm("ausfall-nach-erster-gruppe");
      const antwort = cli(`${ID}:reindex`, "overwrite");
      await schlaf(1500);
      await warteLaufende();
      await schlaf(5000);
      const m = await modal();
      const s = status();
      const nachher = indexSha();
      bilanz.record(PUNKTE[1], antwort.ok === true && antwort.effect === "started" && m === null && nachher === vorher && s.last_reindex === "incomplete" && s.note_count === TOTAL,
        `Antwort ${antwort.effect}; 5 s nach Ende Fenster ${m ? JSON.stringify(m.titel) : "keins"}; index.bin ${vorher} → ${nachher}; last_reindex ${s.last_reindex}, ${s.note_count} Notizen`);
      await wegMitFenstern();
    });

    await bilanz.punkt(PUNKTE[2], async () => {
      await setzeModell(B);
      const { vorher, fenster } = await gehaltenMitFenster();
      bericht.fenster = fenster;
      await bild("fenster-neuaufbau-unvollstaendig");
      const erwartet = EN["confirm.heldRebuild.message"].replace("{0}", String(TOTAL - 32));
      const ok = !!fenster && fenster.anzahl === 1 && fenster.titel === EN["confirm.heldRebuild.title"] && fenster.zeilen[0] === erwartet && fenster.zeilen.length === 7
        && fenster.zeilen[6] === EN["confirm.heldRebuild.more"].replace("{0}", String(TOTAL - 32 - 5))
        && fenster.knoepfe[0]?.startsWith(EN["confirm.heldRebuild.cancel"]) === true && fenster.knoepfe[1]?.startsWith(EN["confirm.heldRebuild.confirm"]) === true && indexSha() === vorher;
      bilanz.record(PUNKTE[2], ok, fenster ? `„${fenster.titel}“; ${fenster.zeilen.join(" / ")}; Knöpfe ${fenster.knoepfe.join(" | ")}; Fokus ${fenster.fokus}; index.bin bei offenem Fenster ${indexSha() === vorher ? "unverändert" : "geändert"}` : "kein Fenster");
    });

    await bilanz.punkt(PUNKTE[3], async () => {
      const f = await modal();
      if (!f) throw new Error("kein Fenster offen, die Vorgabe ist nicht messbar");
      const vorher = indexSha();
      await taste("Enter", "Enter", 13, "\r");
      await schlaf(3000);
      const nach = await modal();
      const nachher = indexSha();
      const s = status();
      bericht.enter = { fokus_vorher: f.fokus, fenster_danach: nach };
      bilanz.record(PUNKTE[3], nachher === vorher && s.note_count === TOTAL && s.last_reindex === "incomplete",
        `Fokus vor Enter: ${f.fokus}; Fenster danach: ${nach ? "offen" : "zu"}; index.bin ${vorher} → ${nachher}; ${s.note_count} Notizen`);
      await wegMitFenstern();
    });

    await bilanz.punkt(PUNKTE[4], async () => {
      await setzeModell(B);
      const { vorher, fenster } = await gehaltenMitFenster();
      if (!fenster) throw new Error("kein Fenster erschienen");
      await taste("Escape", "Escape", 27);
      await schlaf(3000);
      const nach = await modal();
      const s = status();
      bilanz.record(PUNKTE[4], nach === null && indexSha() === vorher && s.note_count === TOTAL, `Fenster danach: ${nach ? "offen" : "zu"}; index.bin ${vorher} → ${indexSha()}; ${s.note_count} Notizen`);
      await wegMitFenstern();
    });

    await bilanz.punkt(PUNKTE[5], async () => {
      await setzeModell(B);
      const { vorher, fenster } = await gehaltenMitFenster();
      if (!fenster) throw new Error("kein Fenster erschienen");
      const geklickt = await clickReal(c, knopf(EN["confirm.heldRebuild.cancel"]));
      await schlaf(3000);
      const nach = await modal();
      const s = status();
      bilanz.record(PUNKTE[5], geklickt && nach === null && indexSha() === vorher && s.note_count === TOTAL, `Klick ${geklickt}; Fenster danach: ${nach ? "offen" : "zu"}; index.bin ${vorher} → ${indexSha()}; ${s.note_count} Notizen`);
      await wegMitFenstern();
    });

    await bilanz.punkt(PUNKTE[6], async () => {
      await setzeModell(B);
      const { vorher, fenster } = await gehaltenMitFenster();
      if (!fenster) throw new Error("kein Fenster erschienen");
      await clearNotices(c);
      const geklickt = await clickReal(c, knopf(EN["confirm.heldRebuild.confirm"]));
      await schlaf(4000);
      const meldung = await notices(c);
      const nach = await modal();
      const s = status();
      const liste = await c.evaluate<string>(`return app.vault.adapter.getFullPath(app.plugins.plugins["vault-retrieval"].pendingQueue.file);`);
      const pending = existsSync(liste) ? readFileSync(liste, "utf8") : "";
      const fehlende = Object.keys(plan.vault_files).filter((p) => pending.includes(p)).length;
      await bild("nach-dem-ja");
      const erwartet = EN["main.heldWritten"].replace("{0}", "32");
      bericht.ja = { meldung, status: s, pending_pfade: fehlende };
      bilanz.record(PUNKTE[6], geklickt && nach === null && indexSha() !== vorher && s.note_count === 32 && s.queued_notes === TOTAL - 32 && s.last_reindex === "incomplete" && meldung.includes(erwartet),
        `index.bin ${vorher} → ${indexSha()}; ${s.note_count} Notizen, ${s.queued_notes} vorgemerkt (${fehlende} in der Warteliste), last_reindex ${s.last_reindex}; Meldung ${JSON.stringify(meldung.slice(0, 200))}`);
      await wegMitFenstern();
    });

    await bilanz.punkt(PUNKTE[7], async () => {
      await setzeModell(A);   // der Index trägt nach F6 das Modell B: zurück ist wieder ein Wechsel
      const vorher = indexSha();
      const zeilenVorher = status().note_count;
      await arm("ausfall-sofort");
      await aufBefehl();
      const meldung = await notices(c);
      await schlaf(5000);
      const m = await modal();
      const s = status();
      bilanz.record(PUNKTE[7], m === null && indexSha() === vorher && s.last_reindex === "failed" && s.note_count === zeilenVorher && meldung.includes(EN["main.blockedIncomplete"].slice(2, 40)),
        `5 s nach Ende Fenster ${m ? JSON.stringify(m.titel) : "keins"}; index.bin ${vorher} → ${indexSha()}; last_reindex ${s.last_reindex}, ${s.note_count} Notizen; Meldung ${JSON.stringify(meldung.slice(0, 220))}`);
      await wegMitFenstern();
    });
  } finally {
    await aufraeumen();
    bilanz.abschluss();
  }
});

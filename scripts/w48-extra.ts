// Wegwerf-Treiber W48 (b-rag): Zusatzpunkte am echten Obsidian. Lauf: npx esbuild scripts/w48-extra.ts --bundle --platform=node --format=esm --outfile=.w48-extra.mjs && node .w48-extra.mjs (Ports/Lock wie gui-smoke.ts; braucht das Kit-main-Vendoring).
/**
 * W48 b-rag: Zusatzmessungen am gebauten vault-rag (Kit-main), eigene Zweitinstanz nach dem vollen gui-smoke.
 * B9 (pending.json / integrator.json abbruchsicher), Bereitschaft no-note, modelInfo mit Frist.
 * Wegwerf-Treiber (Baum smoke/w48-b-rag-vault-rag); nie ins Plugin-Repo main.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync, writeFileSync } from "node:fs";
import { attachTo, bereiteInstanzVor, pollUntil } from "../../../tools/obsidian-cdp/cdp.js";
import { createBilanz, parseArgs, runDriver } from "../../../tools/obsidian-cdp/bilanz.js";
import { capture } from "../../../tools/obsidian-cdp/shot.js";

const PLUGIN_ID = "vault-retrieval";
const VAULT = "vault-rag";
const PUNKTE = [
  "B9 pending.json: Abbruch nach Schritt 2 (nur .prev) - neue Warteschlange laedt 3 Pfade",
  "B9 pending.json: Abbruch in Schritt 1 (Ziel heil, .tmp abgeschnitten) - laedt 3 Pfade",
  "B9 pending.json: nur eine abgeschnittene .tmp - wird nicht geglaubt (0 Pfade)",
  "B9 pending.json: Kontrolle - ein Leser, der nur das Ziel kennt, saehe die Liste leer",
  "B9 pending.json: Plugin neu geladen mit nur .prev - Warteschlange nicht leer",
  "B9 integrator.json: Plugin neu geladen mit nur .prev und abgeschnittener .tmp - Speicher unveraendert",
  "B9 integrator.json: Kontrolle - ein leerer Start sah anders aus",
  "no-note: kein Editor offen - Befehl zeigt den Hinweis",
  "no-note: Kontrolle - mit offener Notiz und Markierung bereit, kein Hinweis",
  "modelInfo: Endpunkt antwortet nie - endet binnen Frist mit null",
  "modelInfo: Kontrolle - antwortender Endpunkt liefert Details sofort",
] as const;
const bilanz = createBilanz({ punkte: PUNKTE });
const record = (n: (typeof PUNKTE)[number], ok: boolean, d: string): void => bilanz.record(n, ok, d);
const unmeasured = (n: (typeof PUNKTE)[number], d: string): void => bilanz.unmeasured(n, d);

function bleibtHaengen(): Promise<{ url: string; server: Server; verbindungen: () => number }> {
  let n = 0;
  const server = createServer(() => { n++; });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server, verbindungen: () => n })));
}
function antwortet(): Promise<{ url: string; server: Server }> {
  const server = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url?.startsWith("/api/v0/models")) {
      res.end(JSON.stringify({ data: [{ id: "w48-modell", type: "llm", arch: "qwen3", max_context_length: 40960, loaded_context_length: 8192, state: "loaded" }] }));
    } else if (req.url?.startsWith("/v1/models")) res.end(JSON.stringify({ data: [{ id: "w48-modell" }] }));
    else { res.statusCode = 404; res.end("{}"); }
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server })));
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const port = Number(args.value("port"));
  if (!Number.isInteger(port)) throw new Error("--port fehlt");
  const bilder = args.value("bilder");
  if (bilder) mkdirSync(bilder, { recursive: true });
  const main = await attachTo("workspace", port, VAULT);
  if (!main) throw new Error("kein Hauptfenster");
  const hang = await bleibtHaengen();
  const ok = await antwortet();
  let gesichert: { chat: string; pendingExists: boolean; pendingText: string; integr: string | null } | null = null;
  try {
    const r = await bereiteInstanzVor(main, { pluginIds: [PLUGIN_ID], nurVault: VAULT });
    console.log(`  Instanz: ${r.hinweis}`);
    gesichert = await main.evaluate(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; const a = app.vault.adapter;
      const pf = p.settings.indexDir + "/pending.json"; const inf = ((p.manifest.dir || (app.vault.configDir + "/plugins/" + p.manifest.id)) + "/integrator.json");
      return { chat: JSON.stringify(p.settings.chatEndpoints),
        pendingExists: await a.exists(pf), pendingText: (await a.exists(pf)) ? await a.read(pf) : "",
        integr: (await a.exists(inf)) ? await a.read(inf) : null };`);

    const b9 = await main.evaluate<{ a: number; b: number; c: number; naiv: number; dateien: string[] }>(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; const a = app.vault.adapter;
      const dir = "_w48scratch";
      const PQ = p.pendingQueue.constructor;
      const sauber = async () => { for (const f of ["pending.json", "pending.json.tmp", "pending.json.prev"]) if (await a.exists(dir + "/" + f)) await a.remove(dir + "/" + f); };
      if (!(await a.exists(dir))) await a.mkdir(dir);
      await sauber();
      const q = new PQ(a, dir); await q.addMany(["n/eins.md", "n/zwei.md", "n/drei.md"]);
      const dateien = (await a.list(dir)).files;
      const voll = await a.read(dir + "/pending.json");
      await a.rename(dir + "/pending.json", dir + "/pending.json.prev");
      await a.write(dir + "/pending.json.tmp", voll.slice(0, 9));
      const qa = new PQ(a, dir); await qa.load();
      const naiv = (await a.exists(dir + "/pending.json")) ? 3 : 0;
      await sauber(); await a.write(dir + "/pending.json", voll); await a.write(dir + "/pending.json.tmp", voll.slice(0, 9));
      const qb = new PQ(a, dir); await qb.load();
      await sauber(); await a.write(dir + "/pending.json.tmp", voll.slice(0, 9));
      const qc = new PQ(a, dir); await qc.load();
      await sauber(); try { await a.rmdir(dir, false); } catch {}
      return { a: qa.size, b: qb.size, c: qc.size, naiv, dateien };`);
    record(PUNKTE[0], b9.a === 3, `geladen ${b9.a} (Soll 3); Dateien nach dem Schreiben: ${b9.dateien.join(", ")}`);
    record(PUNKTE[1], b9.b === 3, `geladen ${b9.b} (Soll 3)`);
    record(PUNKTE[2], b9.c === 0, `geladen ${b9.c} (Soll 0)`);
    record(PUNKTE[3], b9.naiv === 0, `Leser nur mit Ziel: ${b9.naiv} Pfade im Zustand nach Schritt 2 (Soll 0)`);

    const vor = await main.evaluate<{ store: string; pf: string; inf: string }>(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; const a = app.vault.adapter;
      p.embedAfterQuiet?.cancel?.();
      const pf = p.settings.indexDir + "/pending.json"; const inf = ((p.manifest.dir || (app.vault.configDir + "/plugins/" + p.manifest.id)) + "/integrator.json");
      p.pendingQueue.drain(); await p.pendingQueue.addMany(["Notes/Atomic notes.md", "Notes/Zettelkasten.md", "Notes/Evergreen notes.md"]);
      p.integratorStore.resolve("W48/probe.md", "W48/ziel-probe.md", "rejected");
      await p.saveIntegratorStore();
      const soll = p.integratorStore.serialize();
      for (const f of [pf, inf]) { const t = await a.read(f); await a.rename(f, f + ".prev"); await a.write(f + ".tmp", t.slice(0, 7)); }
      return { store: soll, pf, inf };`);
    await main.evaluate(`
      const id = ${JSON.stringify(PLUGIN_ID)};
      await app.plugins.disablePlugin(id); await new Promise(r => setTimeout(r, 500)); await app.plugins.enablePlugin(id);
      return true;`);
    const nach = await pollUntil<{ size: number; store: string; pendingDatei: boolean; prevDa: boolean }>(main, `
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      if (!p || !p.pendingQueue || !p.integratorStore) return null;
      const a = app.vault.adapter; const pf = ${JSON.stringify(vor.pf)};
      return { size: p.pendingQueue.size, store: p.integratorStore.serialize(), pendingDatei: await a.exists(pf), prevDa: await a.exists(pf + ".prev") };`, 30000, 300);
    if (!nach) { for (const i of [4, 5, 6] as const) unmeasured(PUNKTE[i], "Plugin nach dem Neuladen nicht erreichbar"); }
    else {
      record(PUNKTE[4], nach.size >= 3, `Warteschlange direkt nach dem Neuladen: ${nach.size} (Soll >= 3; pending.json da=${nach.pendingDatei}, .prev da=${nach.prevDa})`);
      record(PUNKTE[5], nach.store === vor.store && nach.store.includes("W48/ziel-probe.md"), `Speicher gleich vorher: ${nach.store === vor.store}, traegt die Probe: ${nach.store.includes("W48/ziel-probe.md")}`);
      const leer = await main.evaluate<string>(`const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; const S = p.integratorStore.constructor; return new S().serialize();`).catch(() => "");
      record(PUNKTE[6], leer !== "" && leer !== vor.store, `leerer Start saehe so aus: ${leer.slice(0, 60)}`);
    }

    const noNote = await main.evaluate<{ kind: string; blatt: string[]; hinweis: string }>(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      for (const t of ["markdown", "empty"]) app.workspace.detachLeavesOfType(t);
      document.querySelectorAll(".notice").forEach(n => n.remove());
      const blatt = []; app.workspace.iterateRootLeaves(l => blatt.push(l.view.getViewType()));
      app.commands.executeCommandById(${JSON.stringify(PLUGIN_ID + ":reformat-selection")});
      await new Promise(r => setTimeout(r, 700));
      return { kind: (p.reformatReadiness ? p.reformatReadiness().kind : "n/a"), blatt, hinweis: [...document.querySelectorAll(".notice")].map(n => n.textContent).join(" | ") };`);
    if (bilder) { try { writeFileSync(`${bilder}/no-note-hinweis.png`, await capture(main)); } catch (e) { console.log("  (Bild:", String(e), ")"); } }
    record(PUNKTE[7], noNote.hinweis.includes("No note open in editing mode"), `Wurzelblaetter [${noNote.blatt.join(",")}], Bereitschaft ${noNote.kind}, Hinweis ${JSON.stringify(noNote.hinweis)}`);
    const ctl = await main.evaluate<{ kind: string; hinweis: string; modal: boolean }>(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      document.querySelectorAll(".notice").forEach(n => n.remove());
      const f = app.vault.getAbstractFileByPath("Notes/Atomic notes.md");
      const leaf = app.workspace.getLeaf(false); await leaf.openFile(f, { state: { mode: "source" } });
      await new Promise(r => setTimeout(r, 600));
      const ed = app.workspace.activeEditor?.editor; ed.focus(); ed.setSelection({ line: 0, ch: 0 }, { line: 0, ch: 5 });
      await new Promise(r => setTimeout(r, 300));
      app.commands.executeCommandById(${JSON.stringify(PLUGIN_ID + ":reformat-selection")});
      await new Promise(r => setTimeout(r, 900));
      const hinweis = [...document.querySelectorAll(".notice")].map(n => n.textContent).join(" | ");
      const modal = !!document.querySelector(".modal-container, .prompt");
      const kind = (p.reformatReadiness ? p.reformatReadiness().kind : "n/a");
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await new Promise(r => setTimeout(r, 300));
      app.workspace.detachLeavesOfType("markdown");
      return { kind, hinweis, modal };`);
    record(PUNKTE[8], (ctl.kind === "ready" || ctl.kind === "n/a") && ctl.modal && !ctl.hinweis.includes("No note open"), `Bereitschaft ${ctl.kind}, Hinweis ${JSON.stringify(ctl.hinweis)}, Auswahlfenster offen ${ctl.modal}`);

    const mi = await main.evaluate<{ ms: number; wert: unknown }>(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      const ep = p.settings.chatEndpoints[0]; const alt = ep.url; ep.url = ${JSON.stringify(hang.url)};
      const t0 = performance.now(); let wert;
      try { wert = await p.chatClient.modelInfo(ep.model || "w48-modell"); } catch (e) { wert = "WURF " + e; }
      const ms = Math.round(performance.now() - t0); ep.url = alt;
      return { ms, wert };`);
    record(PUNKTE[9], mi.wert === null && mi.ms >= 3000 && mi.ms <= 7000 && hang.verbindungen() >= 1, `modelInfo ${JSON.stringify(mi.wert)} nach ${mi.ms} ms (Soll null, 3000 bis 7000 ms; Dummy sah ${hang.verbindungen()} Anfrage)`);
    const mk = await main.evaluate<{ ms: number; wert: unknown }>(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      const ep = p.settings.chatEndpoints[0]; const alt = ep.url; ep.url = ${JSON.stringify(ok.url)};
      const t0 = performance.now(); let wert;
      try { wert = await p.chatClient.modelInfo("w48-modell"); } catch (e) { wert = "WURF " + e; }
      const ms = Math.round(performance.now() - t0); ep.url = alt;
      return { ms, wert };`);
    record(PUNKTE[10], mk.wert !== null && typeof mk.wert === "object" && mk.ms < 2000, `modelInfo ${JSON.stringify(mk.wert)} nach ${mk.ms} ms`);
  } finally {
    hang.server.closeAllConnections?.(); hang.server.close(); ok.server.close();
    if (gesichert) {
      await main.evaluate(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; const a = app.vault.adapter;
        p.settings.chatEndpoints = JSON.parse(${JSON.stringify(gesichert.chat)});
        const pf = p.settings.indexDir + "/pending.json"; const inf = ((p.manifest.dir || (app.vault.configDir + "/plugins/" + p.manifest.id)) + "/integrator.json");
        for (const f of [pf, inf]) for (const s of ["", ".tmp", ".prev"]) if (await a.exists(f + s)) await a.remove(f + s);
        if (${JSON.stringify(gesichert.pendingExists)}) await a.write(pf, ${JSON.stringify(gesichert.pendingText)});
        ${gesichert.integr !== null ? `await a.write(inf, ${JSON.stringify(gesichert.integr)});` : ""}
        p.pendingQueue.drain(); await p.pendingQueue.load();
        return true;`).catch((e) => console.log("  (Rueckschreiben:", String(e), ")"));
    }
    main.close();
  }
  bilanz.abschluss();
}
runDriver(main);

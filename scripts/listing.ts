/**
 * Aufnahmen für die Store-Bilder und den README-Clip (clipwerk). Die README-Bilder bleiben bei `shots.ts`. Vertrag: `docs/images/README.md`
 * § Store listing. Gemeinsame Schritte (dunkel, Fenstermaß, Herkunft, Bild samt JSON, Sequenz, CORS): `tools/obsidian-cdp/` im Dach.
 *
 * ## Treffer und Antworten sind echt
 *
 * Index und Suche rechnet Ollama (`qwen3-embedding:8b`, muss laufen und vorhanden sein; der Treiber zieht nichts nach). Chat, Umformatieren und
 * Smart Apply antworten von einem Modell in LM Studio: Der Treiber lädt es, entlädt nur, was er selbst geladen hat, und bricht ab, wenn ein
 * fremdes Sprachmodell geladen ist. Davor steht nur der CORS-Durchreicher; an LM Studio wird nichts umgestellt.
 *
 * ```bash
 * npm run build && npm run shots -- --setup
 * # Zweitinstanz mit eigenem Profil und Port, Lock, Arbeitsbaum committet (Dach: tools/obsidian-cdp/messlauf.sh, RUNNER=listing)
 * npm run listing -- --port <port> --only messung        # Messlauf ohne Bilder und ohne Sprachmodell
 * npm run listing -- --port <port> [--only <namen>]      # Aufnahmen; --list nennt die Namen
 * ```
 *
 * `VAULT_RAG_MODELL` wählt das Sprachmodell.
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { argv, cwd, env, exit } from "node:process";

import { type Cdp, attachTo, bereiteInstanzVor, closeExtraLeaves, openExisting, pollUntil, requireVisible } from "../../../tools/obsidian-cdp/cdp.js";
import { mobilAus, mobilEin } from "../../../tools/obsidian-cdp/chat-layout.js";
import { corsDurchreicher, type CorsDurchreicher } from "../../../tools/obsidian-cdp/cors-durchreicher.js";
import { bereichSetzen, dunkelBereit, herkunftAus, nimmMotiv, sequenzSchrift, type Herkunft, type Motiv } from "../../../tools/obsidian-cdp/listing.js";
import type { Schritt } from "../../../tools/obsidian-cdp/sequenz.js";
import { aufnehmen, ergebnisSchreiben, tasteSenden } from "../../../tools/obsidian-cdp/sequenz-aufnahme.js";
import { capture, setWindowSize, type Rect } from "../../../tools/obsidian-cdp/shot.js";
import { buildHerkunft, stagingVaultDir } from "../../../tools/obsidian-cdp/vault.js";
import { bisRuhig, EMBEDDING_MODELL, ERSATZFRAGEN, ErkennungsFehler, fremdeModelle, OBEN, ollamaHat, rangUrteil, SUCHFRAGE } from "./listing-kern.js";

const PLUGIN_ID = "vault-retrieval";
const REPO_NAME = "vault-rag";
const HUB = "vault-retrieval-hub";
const OUT_DIR = "out/listing";
const NOTIZEN = "docs/images/fixture/listing/notes";
const DICHTE = 4;
const TELEFON: Rect = { x: 0, y: 0, width: 440, height: 956 };
/** Breit: Notiz und Suche nebeneinander, je 400 CSS-Pixel; ab 400 px stehen die Tab-Namen neben den Symbolen. */
const SEQUENZ = { name: "suche-oeffnen", breite: 800, hoehe: 317, leiste: 400, dichte: 3 };
const MODELL = env.VAULT_RAG_MODELL ?? "qwen/qwen3.8-27b";
const KONTEXTLAENGE = 16384;
const CHATFRAGE = "How can I remember what I read? Answer in two sentences.";
const START_NOTIZ = "Notes/Bread baking.md";
const HELD = "Notes/Spaced repetition.md";
const LESEN_NOTIZ = "Notes/Reading workflow.md";
const LINK_NOTIZ = "Notes/Recall practice.md";
const TABELLE = "Notes/Weekly review.md";
const BESPRECHUNG = "Notes/Team sync.md";
const KONFIG = ["theme", "cssTheme", "showRibbon", "readableLineLength", "showInlineTitle", "showViewHeader", "livePreview", "propertiesInDocument"];

const P = `app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]`;
/** Sichtbare Treffer eines Selektors (Panels bleiben montiert, verdeckte zählen nicht). */
const V = (sel: string): string => `[...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1; })`;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const flag = (name: string): string | undefined => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const erwarte: (ok: unknown, was: string) => asserts ok = (ok, was) => { if (!ok) throw new Error(was); };
const ablage = (): string => env.LISTING_DIAGNOSE ?? join(cwd(), OUT_DIR);
const vaultDir = (): string => stagingVaultDir(REPO_NAME);
const pluginDir = (): string => join(vaultDir(), ".obsidian", "plugins", PLUGIN_ID);

/** Adresse des Chat-Endpunkts; mit Sprachmodell die des Durchreichers. */
let chatUrl = "http://localhost:1234";

/** Zustand nicht erkannt: die Stelle als HTML mitgeben. */
async function unerkannt(cdp: Cdp, was: string, sel = ".workspace"): Promise<never> {
  const html = await cdp.evaluate<string>(`return document.querySelector(${JSON.stringify(sel)})?.outerHTML ?? document.body.outerHTML;`).catch(() => "");
  throw new ErkennungsFehler(was, html);
}

async function warte(cdp: Cdp, rumpf: string, was: string, ms = 15_000, sel?: string): Promise<void> {
  if (!(await pollUntil<boolean>(cdp, rumpf, ms, 200))) await unerkannt(cdp, was, sel);
}

// --- Modelle -------------------------------------------------------------------

async function embeddingDa(): Promise<void> {
  const antwort = await fetch("http://127.0.0.1:11434/api/tags", { signal: AbortSignal.timeout(5_000) }).catch(() => null);
  erwarte(antwort?.ok, "Ollama antwortet nicht auf 127.0.0.1:11434: nichts gestartet, nichts aufgenommen");
  erwarte(ollamaHat(await antwort.json(), EMBEDDING_MODELL), `Ollama hat ${EMBEDDING_MODELL} nicht: nichts nachgeladen, nichts aufgenommen`);
}

const lms = (...a: string[]): string => execFileSync(join(homedir(), ".lmstudio", "bin", "lms"), a, { encoding: "utf-8", timeout: 300_000 });

/** Lädt das Modell, wenn keines geladen ist; liefert, was am Ende zurückzunehmen ist. */
function modellBereit(): () => void {
  const ps = lms("ps", "--json");
  const fremd = fremdeModelle(ps, MODELL);
  erwarte(fremd.length === 0, `LM Studio hat ein anderes Modell geladen (${fremd.join(", ")}): nichts entladen, nichts aufgenommen`);
  if ((JSON.parse(ps) as { identifier: string }[]).some((m) => m.identifier === MODELL)) { console.log(`Modell ${MODELL} war schon geladen`); return () => undefined; }
  lms("load", MODELL, "--identifier", MODELL, "--context-length", String(KONTEXTLAENGE), "--ttl", "1200", "-y");
  console.log(`Modell ${MODELL} geladen`);
  let offen = true;
  return () => { if (!offen) return; offen = false; lms("unload", MODELL); console.log(`Modell ${MODELL} entladen`); };
}

// --- Vault und Plugin ------------------------------------------------------------

/** Löschen mit begrenzter Wiederholung: Ein Nachzügler des Plugins lässt `rmSync` sonst mit ENOTEMPTY abbrechen. */
const loesche = (pfad: string): void => rmSync(pfad, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });

/** Vault-Inhalt ohne `.obsidian` samt Größe und Änderungszeit. */
function vaultStand(): string {
  return (readdirSync(vaultDir(), { recursive: true }) as string[])
    .filter((e) => !e.startsWith(".obsidian"))
    .map((e) => { const s = statSync(join(vaultDir(), e), { throwIfNoEntry: false }); return `${e} ${s?.size} ${s?.mtimeMs}`; })
    .sort().join("\n");
}

/** Vor jedem Aufräumen: Das Plugin ist aus, und sein letzter Schreibvorgang (`_vaultrag/pending.json`) ist durch. */
async function vaultRuhig(): Promise<void> {
  if (!(await bisRuhig(vaultStand))) throw new Error("Der Vault kommt nicht zur Ruhe: es wird noch geschrieben");
}

/** Vault-Inhalt ohne `.obsidian` und der Plugin-Ordner, zum Zurücklegen. */
function sichern(): () => void {
  const ziel = mkdtempSync(join(tmpdir(), "vault-rag-listing-"));
  const inhalt = (): string[] => readdirSync(vaultDir()).filter((e) => e !== ".obsidian");
  for (const e of inhalt()) cpSync(join(vaultDir(), e), join(ziel, "vault", e), { recursive: true });
  cpSync(pluginDir(), join(ziel, "plugin"), { recursive: true });
  return () => {
    for (const e of inhalt()) loesche(join(vaultDir(), e));
    if (existsSync(join(ziel, "vault"))) cpSync(join(ziel, "vault"), vaultDir(), { recursive: true });
    loesche(pluginDir());
    cpSync(join(ziel, "plugin"), pluginDir(), { recursive: true });
    rmSync(ziel, { recursive: true, force: true });
  };
}

interface Stand { integrator?: boolean; smartApply?: boolean }
let geladen = "";

const datenFuer = (s: Stand): string => JSON.stringify({
  embeddingEndpoints: [{ url: "http://localhost:11434", model: EMBEDDING_MODELL }],
  chatEndpoints: [{ url: chatUrl, model: MODELL }],
  indexDir: "_vaultrag", k: 20,
  integratorEnabled: s.integrator === true, smartApplyEnabled: s.smartApply === true,
  linkTarget: "section", linkHeading: "Related notes",
}, null, 2);

const aus = (cdp: Cdp): Promise<unknown> => cdp.evaluate(`await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)}); return true;`);

async function an(cdp: Cdp): Promise<void> {
  await cdp.evaluate(`await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)}); await new Promise((r) => setTimeout(r, 1500)); return true;`);
  await warte(cdp, `return !!${P}?.api;`, "Plugin lädt nicht");
}

/** Plugin mit diesen Einstellungen; neu geladen wird nur, wenn sie sich ändern. */
async function einstellen(cdp: Cdp, s: Stand): Promise<void> {
  const daten = datenFuer(s);
  if (daten === geladen) return;
  await aus(cdp);
  writeFileSync(join(pluginDir(), "data.json"), daten);
  await an(cdp);
  if (existsSync(join(vaultDir(), "_vaultrag", "index.bin"))) await warte(cdp, `return (${P}.index?.manifest?.count ?? 0) > 0;`, "Index lädt nicht", 20_000);
  geladen = daten;
}

async function beispielvault(cdp: Cdp): Promise<void> {
  await aus(cdp);
  await vaultRuhig();
  for (const e of readdirSync(vaultDir())) if (e !== ".obsidian") loesche(join(vaultDir(), e));
  cpSync(join(cwd(), NOTIZEN), vaultDir(), { recursive: true });
  // Vorschläge und Warteschlange früherer Läufe gehören nicht zu diesen Notizen.
  for (const e of readdirSync(pluginDir())) if (!["main.js", "manifest.json", "styles.css", "data.json", ".hotreload"].includes(e)) rmSync(join(pluginDir(), e), { recursive: true, force: true });
  await warte(cdp, `
    const f = app.vault.getAbstractFileByPath(${JSON.stringify(BESPRECHUNG)});
    return !!f && app.vault.getMarkdownFiles().length === ${readdirSync(join(cwd(), NOTIZEN, "Notes")).length + readdirSync(join(cwd(), NOTIZEN, "Templates")).length};
  `, "Vault zeigt die Beispielnotizen nicht", 30_000);
  geladen = "";
  await einstellen(cdp, {});
}

/** Voll-Reindex über den Befehlsweg; liefert die Dauer. */
async function indexBauen(cdp: Cdp): Promise<number> {
  const soll = readdirSync(join(cwd(), NOTIZEN, "Notes")).length;
  const t0 = Date.now();
  await cdp.evaluate(`window.__reindex = null; ${P}.reindexVault().then((ok) => { window.__reindex = String(ok); }); return true;`);
  const fertig = await pollUntil<string>(cdp, `return window.__reindex;`, 300_000, 1000);
  const n = await cdp.evaluate<number>(`return ${P}.index?.manifest?.count ?? 0;`);
  erwarte(fertig === "true" && n === soll, `Index: ${n} statt ${soll} Notizen (Lauf ${fertig ?? "nicht beendet"}); Ollama unter Last?`);
  return Date.now() - t0;
}

// --- Fenster und Panel ------------------------------------------------------------

async function dialogeZu(cdp: Cdp): Promise<void> {
  await cdp.evaluate(`
    for (let i = 0; i < 4 && document.querySelector(".modal-container"); i++) {
      (document.querySelector(".modal-container .modal-close-button") ?? [...document.querySelectorAll(".modal-container button")].at(-1))?.click();
      await new Promise((r) => setTimeout(r, 400));
    }
    return true;
  `);
}

/** Ausgangszustand jedes Motivs: kein Dialog, kein Panel, keine Seitenleiste, die Notizen wie im Fixture. */
async function grundzustand(cdp: Cdp, s: Stand = {}): Promise<void> {
  await dialogeZu(cdp);
  await einstellen(cdp, s);
  for (const pfad of [LINK_NOTIZ, TABELLE]) {
    await cdp.evaluate(`await app.vault.adapter.write(${JSON.stringify(pfad)}, ${JSON.stringify(readFileSync(join(cwd(), NOTIZEN, pfad), "utf-8"))}); return true;`);
  }
  await cdp.evaluate(`
    ${P}.integratorStore.remove?.(${JSON.stringify(LINK_NOTIZ)});
    ${P}.settings.k = 20;
    app.workspace.detachLeavesOfType(${JSON.stringify(HUB)});
    app.workspace.leftSplit.collapse();
    app.workspace.rightSplit.collapse();
    await new Promise((r) => setTimeout(r, 500));
    return true;
  `);
}

async function notiz(cdp: Cdp, pfad: string, modus: "preview" | "source" = "preview"): Promise<void> {
  erwarte(await openExisting(cdp, pfad, modus), `${pfad} ließ sich nicht öffnen`);
  await closeExtraLeaves(cdp);
  await sleep(500);
}

/** Panel öffnen und auf den Tab schalten, wie Befehl und Tab-Leiste es tun. */
async function hub(cdp: Cdp, tab: string): Promise<void> {
  await cdp.evaluate(`
    await ${P}.openHub(${JSON.stringify(tab)});
    const leaf = app.workspace.getLeavesOfType(${JSON.stringify(HUB)})[0];
    leaf.view.showTab(${JSON.stringify(tab)});
    await new Promise((r) => setTimeout(r, 700));
    return true;
  `);
  await warte(cdp, `return ${V(".okit-hub-root")}.length === 1;`, `Panel mit Tab ${tab} erscheint nicht`);
}

/**
 * `bereichSetzen` für das Notizblatt über dem geteilten Panel: Eine Änderung der Fensterhöhe geht dort je zur Hälfte an beide Blätter, der Rest
 * halbiert sich deshalb nur je Schritt, und die vier Schritte des Bausteins reichen nicht (gemessen: 304 statt 300). Jeder weitere Anlauf setzt
 * beim erreichten Maß an; die Grenze des Bausteins (2 px) bleibt.
 */
async function bereichImTeiler(cdp: Cdp, breite: number, hoehe: number): Promise<void> {
  for (let anlauf = 1; ; anlauf++) {
    try { await bereichSetzen(cdp, breite, hoehe); return; } catch (e) { if (anlauf >= 3) throw e; }
  }
}

/** Notiz links, Panel rechts in der Seitenleiste; der Ausschnitt ist `breite` × `hoehe`. */
async function daneben(cdp: Cdp, pfad: string, tab: string, breite: number, hoehe: number, leiste: number): Promise<Rect> {
  await notiz(cdp, pfad);
  await hub(cdp, tab);
  await cdp.evaluate(`const rs = app.workspace.rightSplit; rs.expand(); rs.setSize(${leiste}); await new Promise((r) => setTimeout(r, 700)); return true;`);
  return bereichSetzen(cdp, breite, hoehe, { umfang: "mit-leiste" });
}

/** Nur die Seitenleiste als Ausschnitt, in einem Fenster, das ihr `hoehe` lässt. */
async function leiste(cdp: Cdp, pfad: string, tab: string, breite: number, hoehe: number, pane = HUB): Promise<Rect> {
  const ganz = await daneben(cdp, pfad, tab, breite + 300, hoehe, breite);
  return cdp.evaluate<Rect>(`const r = app.workspace.getLeavesOfType(${JSON.stringify(pane)})[0].view.contentEl.getBoundingClientRect(); return { x: r.x, y: ${ganz.y}, width: r.width, height: ${hoehe} };`);
}

/** Jeder sichtbare Treffer des Selektors liegt ganz im Ausschnitt, mindestens `mindestens` Stück: nichts ist am Rand durchgeschnitten. */
async function ganzDrin(cdp: Cdp, box: Rect, sel: string, mindestens = 1): Promise<void> {
  const r = await cdp.evaluate<{ n: number; draussen: number }>(`
    const alle = ${V(sel)}.map((e) => e.getBoundingClientRect());
    return { n: alle.length, draussen: alle.filter((r) => r.left < ${box.x - 1} || r.right > ${box.x + box.width + 1} || r.top < ${box.y - 1} || r.bottom > ${box.y + box.height + 1}).length };
  `);
  if (r.n < mindestens) await unerkannt(cdp, `${sel}: ${r.n} sichtbare Elemente, erwartet ${mindestens}`);
  erwarte(r.draussen === 0, `${sel}: ${r.draussen} von ${r.n} ragen aus dem Ausschnitt ${Math.round(box.width)} × ${Math.round(box.height)}`);
}

const treffernamen = (cdp: Cdp, sel: string): Promise<string[]> => cdp.evaluate<string[]>(`return ${V(sel)}.map((e) => e.textContent.trim());`);
const TREFFER = ".vault-rag-search-results .okit-hit";
const NAMEN = ".vault-rag-search-results .okit-hit-title";
const EINGABE = ".vault-rag-search-input";

/** Nach der Eingabe auf Treffer warten; „offline“ und Ähnliches ist ein schlechtes Ergebnis, Schweigen ein Treiberfehler. */
async function aufTreffer(cdp: Cdp): Promise<string[]> {
  if (!(await pollUntil<boolean>(cdp, `return ${V(TREFFER)}.length > 0;`, 45_000, 100))) {
    const status = await cdp.evaluate<string>(`return ${V(".vault-rag-search-state")}[0]?.textContent ?? "";`);
    if (status) throw new Error(`Suche ohne Treffer: ${status}`);
    await unerkannt(cdp, "weder Treffer noch Statuszeile in der Suche", ".okit-hub-root");
  }
  await sleep(700);
  return treffernamen(cdp, NAMEN);
}

async function suche(cdp: Cdp, frage: string): Promise<string[]> {
  await cdp.evaluate(`const e = ${V(EINGABE)}[0]; e.value = ${JSON.stringify(frage)}; e.dispatchEvent(new Event("input", { bubbles: true })); return true;`);
  const namen = await aufTreffer(cdp);
  const grund = rangUrteil(namen);
  erwarte(grund === null, `Rangfolge: ${grund}`);
  return namen;
}

/** Obsidians eigene Suche links; sie darf zu dieser Frage nichts finden. */
async function wortsuche(cdp: Cdp, frage: string): Promise<void> {
  await cdp.evaluate(`app.internalPlugins.getPluginById("global-search").instance.openGlobalSearch(${JSON.stringify(frage)}); app.workspace.leftSplit.expand(); await new Promise((r) => setTimeout(r, 1500)); return true;`);
  const SUCHE = `.workspace-leaf-content[data-type="search"]`;
  const stand = await pollUntil<string>(cdp, `
    const s = ${V(SUCHE)}[0];
    if (!s) return null;
    const funde = [...s.querySelectorAll(".search-result-file-title")].map((e) => e.textContent.trim());
    if (funde.length) return "funde: " + funde.join(", ");
    return s.innerText.includes("No matches found") ? "leer" : null;
  `, 15_000, 300);
  if (!stand) await unerkannt(cdp, "Obsidians Suche zeigt weder Funde noch „No matches found“", SUCHE);
  erwarte(stand === "leer", `Obsidians Wortsuche findet etwas (${stand}): Frage ändern`);
}

async function panelStehtAuf(cdp: Cdp, box: Rect): Promise<void> {
  await ganzDrin(cdp, box, ".okit-hub-bar");
}

// --- Motive -----------------------------------------------------------------------

interface Vorlage { name: string; mobil: boolean; modell?: boolean; hauptstelle: string; run(cdp: Cdp): Promise<Rect> }

const VORLAGEN: Vorlage[] = [
  {
    // Notiz oben, Panel darunter (im Hauptbereich geteilt): So passen beide in einen Ausschnitt, dessen Schrift im Store lesbar bleibt.
    name: "ergebnis", mobil: false, hauptstelle: ".vault-retrieval-hub .okit-hit-title, .okit-hub-root .okit-hit-title",
    async run(cdp) {
      await grundzustand(cdp);
      await notiz(cdp, HELD);
      await cdp.evaluate(`
        ${P}.settings.k = 5;
        const oben = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
        const unten = app.workspace.createLeafBySplit(oben, "horizontal");
        await unten.setViewState({ type: ${JSON.stringify(HUB)}, active: true });
        unten.view.showTab("related");
        app.workspace.setActiveLeaf(oben, { focus: true });
        unten.view.refreshContext();
        await new Promise((r) => setTimeout(r, 800));
        return true;
      `);
      await bereichImTeiler(cdp, 360, 300);
      await sleep(600);
      const box = await cdp.evaluate<Rect>(`
        const o = app.workspace.getMostRecentLeaf(app.workspace.rootSplit).view.contentEl.getBoundingClientRect();
        const u = app.workspace.getLeavesOfType(${JSON.stringify(HUB)})[0].view.contentEl.getBoundingClientRect();
        return { x: o.x, y: o.y, width: o.width, height: u.bottom - o.y };
      `);
      await panelStehtAuf(cdp, box);
      await ganzDrin(cdp, box, ".okit-hub-root .okit-hit", 4);
      return box;
    },
  },
  {
    name: "vorher", mobil: false, hauptstelle: `.workspace-leaf-content[data-type="search"] input`,
    async run(cdp) {
      await grundzustand(cdp);
      await notiz(cdp, START_NOTIZ);
      await setWindowSize(cdp, 900, 600);
      await wortsuche(cdp, SUCHFRAGE);
      await cdp.evaluate(`app.workspace.leftSplit.setSize(300); await new Promise((r) => setTimeout(r, 600)); return true;`);
      const box = await cdp.evaluate<Rect>(`const r = ${V(`.workspace-leaf-content[data-type="search"]`)}[0].getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: 240 };`);
      await ganzDrin(cdp, box, `.workspace-leaf-content[data-type="search"] input`);
      return box;
    },
  },
  {
    name: "nachher", mobil: false, hauptstelle: NAMEN,
    async run(cdp) {
      await grundzustand(cdp);
      await cdp.evaluate(`${P}.settings.k = 5; return true;`);
      const box = await leiste(cdp, START_NOTIZ, "search", 300, 260);
      await suche(cdp, SUCHFRAGE);
      await panelStehtAuf(cdp, box);
      await ganzDrin(cdp, box, TREFFER, 5);
      return box;
    },
  },
  {
    name: "bedienung", mobil: false, hauptstelle: ".vault-rag-int-card .okit-hit-title",
    async run(cdp) {
      await grundzustand(cdp, { integrator: true });
      const box = await daneben(cdp, LINK_NOTIZ, "integrator", 560, 700, 320);
      await annehmen(cdp);
      await panelStehtAuf(cdp, box);
      await ganzDrin(cdp, box, ".vault-rag-int-card .vault-rag-int-accept", 2);
      return box;
    },
  },
  {
    name: "chat", mobil: false, modell: true, hauptstelle: ".okit-chat-turn.is-assistant .okit-stream-body",
    async run(cdp) {
      let letzter = new Error("kein Anlauf");
      for (let anlauf = 1; anlauf <= 3; anlauf++) {
        try {
          geladen = "";
          await grundzustand(cdp);
          const box = await leiste(cdp, HELD, "chat", 340, 560);
          await chat(cdp);
          await panelStehtAuf(cdp, box);
          await ganzDrin(cdp, box, ".vault-rag-chat-source", 2);
          await ganzDrin(cdp, box, ".okit-chat-turn.is-assistant .okit-stream-body");
          return box;
        } catch (e) {
          if (e instanceof ErkennungsFehler) throw e;
          letzter = e as Error;
          console.log(`      · chat, Anlauf ${anlauf}: ${letzter.message}`);
        }
      }
      throw letzter;
    },
  },
  {
    name: "reformat", mobil: false, modell: true, hauptstelle: ".modal .vault-rag-reformat-result",
    async run(cdp) {
      await grundzustand(cdp);
      await notiz(cdp, LESEN_NOTIZ, "source");
      await setWindowSize(cdp, 460, 720);
      await cdp.evaluate(`
        const ed = app.workspace.activeEditor.editor;
        const text = ed.getValue();
        const a = text.indexOf("A good order");
        ed.setSelection(ed.offsetToPos(a), ed.offsetToPos(text.indexOf("\\n\\n", a)));
        return true;
      `);
      await hub(cdp, "reformat");
      await warte(cdp, `const b = ${V(".vault-rag-reformat-btn")}.find((e) => e.textContent.trim() === "→ Table" && !e.disabled); if (!b) return false; b.click(); return true;`, "Knopf „→ Table“ ist nicht bedienbar", 15_000, ".okit-hub-root");
      await warte(cdp, `return ${V(".modal .vault-rag-reformat-result")}.length === 1;`, "keine Vorschau", 15_000);
      await ruhig(cdp, ".modal", 240_000);
      const text = await cdp.evaluate<string>(`return document.querySelector(".modal .vault-rag-reformat-result").textContent;`);
      erwarte(text.includes("|"), `das Ergebnis ist keine Tabelle: ${JSON.stringify(text.slice(0, 120))}`);
      const box = await cdp.evaluate<Rect>(`const r = document.querySelector(".modal").getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height };`);
      await ganzDrin(cdp, box, ".modal button", 3);
      return box;
    },
  },
  {
    name: "smart-apply", mobil: false, modell: true, hauptstelle: ".vault-rag-sa-rank-name",
    async run(cdp) {
      await grundzustand(cdp, { smartApply: true });
      const box = await leiste(cdp, BESPRECHUNG, "smart-apply", 340, 700);
      const wahl = await vorlagenWahl(cdp);
      erwarte(/meeting/i.test(wahl.gewaehlt), `vorgewählt ist „${wahl.gewaehlt}“ statt der Besprechungsvorlage (${wahl.zeilen.join(" · ")})`);
      await warte(cdp, `const b = ${V(".vault-rag-sa-run")}.find((e) => !e.classList.contains("is-disabled")); if (!b) return false; b.click(); return true;`, "Smart-Apply-Knopf bleibt gesperrt", 30_000, ".okit-hub-root");
      const stand = await pollUntil<string>(cdp, `
        if (document.querySelector(".vault-rag-sa-surface")) return "diff";
        const err = ${V(".vault-rag-sa-error")}[0]?.textContent;
        if (err) return "fehler: " + err;
        const hinweis = ${V(".vault-rag-sa-template-hint")}[0]?.textContent;
        return hinweis && !${V(".vault-rag-sa-run")}.some((e) => e.classList.contains("is-disabled")) ? "fehler: " + hinweis : null;
      `, 400_000, 1500);
      if (!stand) await unerkannt(cdp, "Smart Apply endet ohne Vorschlag und ohne Meldung", ".okit-hub-root");
      erwarte(stand === "diff", `Smart Apply: ${stand}`);
      await ruhig(cdp, ".okit-hub-root", 120_000);
      await panelStehtAuf(cdp, box);
      return box;
    },
  },
  {
    name: "ergebnis-mobil", mobil: true, hauptstelle: ".okit-hub-root .okit-hit-title",
    async run(cdp) {
      await grundzustand(cdp);
      await notiz(cdp, HELD);
      await hub(cdp, "related");
      await panelStehtAuf(cdp, TELEFON);
      await ganzDrin(cdp, TELEFON, ".okit-hub-root .okit-hit", 4);
      return TELEFON;
    },
  },
  {
    name: "vorher-mobil", mobil: true, hauptstelle: ".markdown-preview-view p",
    async run(cdp) {
      await grundzustand(cdp);
      await notiz(cdp, LESEN_NOTIZ);
      return TELEFON;
    },
  },
  {
    name: "nachher-mobil", mobil: true, hauptstelle: ".okit-hub-root .okit-hit-title",
    async run(cdp) {
      await grundzustand(cdp);
      await notiz(cdp, LESEN_NOTIZ);
      await hub(cdp, "related");
      await ganzDrin(cdp, TELEFON, ".okit-hub-root .okit-hit", 4);
      return TELEFON;
    },
  },
  {
    name: "bedienung-mobil", mobil: true, hauptstelle: ".vault-rag-int-card .okit-hit-title",
    async run(cdp) {
      await grundzustand(cdp, { integrator: true });
      await notiz(cdp, LINK_NOTIZ);
      await hub(cdp, "integrator");
      await annehmen(cdp);
      await ganzDrin(cdp, TELEFON, ".vault-rag-int-card .vault-rag-int-accept", 2);
      return TELEFON;
    },
  },
  {
    // Mechanisch, ohne Modell und ohne Server: die markierte Tabelle wird über den Befehl zur Liste.
    name: "umformatieren-mobil", mobil: true, hauptstelle: ".markdown-preview-view li",
    async run(cdp) {
      await grundzustand(cdp);
      await notiz(cdp, TABELLE, "source");
      await cdp.evaluate(`
        const ed = app.workspace.activeEditor.editor;
        const text = ed.getValue();
        ed.focus();
        ed.setSelection(ed.offsetToPos(text.indexOf("| Day")), ed.offsetToPos(text.lastIndexOf("|") + 1));
        app.commands.executeCommandById(${JSON.stringify(`${PLUGIN_ID}:reformat-selection`)});
        return true;
      `);
      await warte(cdp, `const i = [...document.querySelectorAll(".suggestion-item")].find((e) => e.textContent.trim() === "Table → list"); if (!i) return false; i.click(); return true;`, "Auswahlliste ohne „Table → list“", 10_000, ".modal-container, .prompt");
      await warte(cdp, `const t = app.workspace.activeEditor?.editor?.getValue() ?? ""; return !t.includes("| Day") && /^- /m.test(t);`, "die Tabelle wurde nicht zur Liste", 10_000);
      await notiz(cdp, TABELLE);
      await warte(cdp, `return ${V(".markdown-preview-view li")}.length >= 3;`, "die Liste steht nicht in der Ansicht");
      return TELEFON;
    },
  },
];

/** Integrator: Vorschläge zur Notiz holen, den ersten annehmen wie ein Nutzer, die Notiz neu zeigen. */
async function annehmen(cdp: Cdp): Promise<void> {
  const r = await cdp.evaluate<string>(`const r = await ${P}.proposeFor(${JSON.stringify(LINK_NOTIZ)}); return r.kind === "proposal" ? "ok:" + r.proposal.links.length : r.kind;`);
  erwarte(r.startsWith("ok:") && Number(r.slice(3)) >= 3, `zu wenige Link-Vorschläge (${r})`);
  await warte(cdp, `const b = ${V(".vault-rag-int-card .vault-rag-int-accept")}[0]; if (!b) return false; b.click(); return true;`, "kein sichtbarer Knopf „Accept“", 10_000, ".okit-hub-root");
  await warte(cdp, `return (await app.vault.adapter.read(${JSON.stringify(LINK_NOTIZ)})).includes("## Related notes");`, "Accept hat nichts in die Notiz geschrieben");
  await warte(cdp, `return ${V(".markdown-preview-view h2")}.some((e) => e.textContent.includes("Related notes")) || app.workspace.getMostRecentLeaf(app.workspace.rootSplit).view.getViewType() === ${JSON.stringify(HUB)};`, "die Vorschau zeigt den neuen Abschnitt nicht");
  await sleep(800);
}

/** Warten, bis sich der Text der Stelle dreimal in Folge nicht mehr ändert. */
async function ruhig(cdp: Cdp, sel: string, ms: number): Promise<void> {
  const ende = Date.now() + ms;
  let vorher = "";
  let gleich = 0;
  while (Date.now() < ende) {
    const jetzt = await cdp.evaluate<string>(`return ${V(sel)}.map((e) => e.innerText).join("|");`);
    gleich = jetzt && jetzt === vorher ? gleich + 1 : 0;
    if (gleich >= 3) return;
    vorher = jetzt;
    await sleep(1500);
  }
  await unerkannt(cdp, `${sel} kommt nicht zur Ruhe`, sel);
}

async function chat(cdp: Cdp): Promise<void> {
  await warte(cdp, `const e = ${V(".okit-chat-input")}[0]; if (!e) return false; e.value = ${JSON.stringify(CHATFRAGE)}; e.dispatchEvent(new Event("input", { bubbles: true })); return true;`, "kein Eingabefeld im Chat", 10_000, ".okit-hub-root");
  await warte(cdp, `return document.querySelectorAll(".vault-rag-ctx-chip").length > 0;`, "kein Kontext zur Frage", 60_000, ".okit-hub-root");
  await cdp.evaluate(`${V(".okit-chat-send")}[0].click(); return true;`);
  const stand = await pollUntil<string>(cdp, `
    const err = ${V(".okit-chat-error")}[0]?.textContent;
    if (err) return "fehler: " + err;
    const a = ${V(".okit-chat-turn.is-assistant .okit-stream-body")}.at(-1);
    return a && a.textContent.trim() && ${V(".vault-rag-chat-source")}.length ? "antwort" : null;
  `, 240_000, 1000);
  if (!stand) await unerkannt(cdp, "weder Antwort noch Fehlermeldung im Chat", ".okit-hub-root");
  erwarte(stand === "antwort", `Chat: ${stand}`);
  await ruhig(cdp, ".okit-hub-root", 180_000);
  const antwort = await cdp.evaluate<string>(`return ${V(".okit-chat-turn.is-assistant .okit-stream-body")}.at(-1).textContent.trim();`);
  erwarte(antwort.length >= 20 && antwort.length <= 420, `Antwort mit ${antwort.length} Zeichen`);
  console.log(`      · Antwort (${MODELL}): ${antwort}`);
}

async function vorlagenWahl(cdp: Cdp): Promise<{ gewaehlt: string; zeilen: string[] }> {
  await warte(cdp, `return ${V(".vault-rag-sa-rank-radio")}.some((e) => e.textContent.trim() === "\\u25C9");`, "keine Vorlage vorgewählt", 60_000, ".okit-hub-root");
  return cdp.evaluate(`
    const zeilen = ${V(".vault-rag-sa-rank-row")};
    const text = (z) => [z.querySelector(".vault-rag-sa-rank-name")?.textContent, z.querySelector(".vault-rag-sa-rank-pct")?.textContent].join(" ");
    return { gewaehlt: text(zeilen.find((z) => z.textContent.includes("\\u25C9"))), zeilen: zeilen.map(text) };
  `);
}

const MOTIVE: Motiv<Cdp>[] = VORLAGEN.map((v) => ({
  name: v.name, mobil: v.mobil, hauptstelle: v.hauptstelle,
  async run(cdp) {
    const box = await v.run(cdp);
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1, buttons: 0 });
    await sleep(500);
    return box;
  },
}));

// --- Sequenz und Messung -------------------------------------------------------

/** Zeitpunkte im Renderer: letzte Eingabe und letzter Stand der Trefferliste. */
const UHR = `
  window.__suche?.wache.disconnect();
  const lauf = window.__suche = { eingabe: 0, treffer: 0, wache: null };
  ${V(EINGABE)}[0].addEventListener("input", () => { lauf.eingabe = performance.now(); });
  lauf.wache = new MutationObserver((m) => { if (m.some((x) => [...x.addedNodes].some((n) => n.classList?.contains("okit-hit")))) lauf.treffer = performance.now(); });
  lauf.wache.observe(document.body, { childList: true, subtree: true });
  return true;
`;
const wartezeit = (cdp: Cdp): Promise<number> => cdp.evaluate<number>(`return Math.round(window.__suche.treffer - window.__suche.eingabe);`);

async function klick(cdp: Cdp, x: number, y: number): Promise<void> {
  const m = { x, y, button: "left", clickCount: 1 };
  await cdp.send("Input.dispatchMouseEvent", { ...m, type: "mouseMoved", button: "none" });
  await cdp.send("Input.dispatchMouseEvent", { ...m, type: "mousePressed" });
  await cdp.send("Input.dispatchMouseEvent", { ...m, type: "mouseReleased" });
}

const rechteck = (cdp: Cdp, ausdruck: string): Promise<Rect | null> => cdp.evaluate<Rect | null>(`const e = ${ausdruck}; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height };`);

/** Leere Suche neben einer fremden Notiz, Eingabe im Fokus, Modell warm. */
async function vorDerSuche(cdp: Cdp): Promise<Rect> {
  await grundzustand(cdp);
  await cdp.evaluate(`${P}.settings.k = 5; const r = await ${P}.api.search("warm up"); return r.ok;`);
  const box = await daneben(cdp, START_NOTIZ, "search", SEQUENZ.breite, SEQUENZ.hoehe, SEQUENZ.leiste);
  await cdp.evaluate(`const e = ${V(EINGABE)}[0]; e.value = ""; e.dispatchEvent(new Event("input", { bubbles: true })); return true;`);
  await sleep(700);
  const r = await rechteck(cdp, `${V(EINGABE)}[0]`);
  if (!r) await unerkannt(cdp, "kein Suchfeld", ".okit-hub-root");
  await klick(cdp, (r as Rect).x + (r as Rect).width / 2, (r as Rect).y + (r as Rect).height / 2);
  await warte(cdp, `return document.activeElement?.classList.contains("vault-rag-search-input");`, "das Suchfeld nimmt keinen Fokus");
  await cdp.evaluate(UHR);
  return box;
}

async function sequenz(cdp: Cdp, herkunft: Herkunft): Promise<string> {
  const box = await vorDerSuche(cdp);
  const stellen: Record<string, number[]> = {};
  const klicks: { key: string; x: number; y: number }[] = [];
  const merke = async (key: string, ausdruck: string): Promise<Rect> => {
    const r = await rechteck(cdp, ausdruck);
    if (!r) await unerkannt(cdp, `${key}: Stelle fehlt`);
    const s = r as Rect;
    stellen[key] = [s.x - box.x, s.y - box.y, s.width, s.height].map((n) => Math.round(n * SEQUENZ.dichte));
    return s;
  };
  await panelStehtAuf(cdp, box);
  await merke("suchfeld", `${V(EINGABE)}[0]`);
  let dauer = 0;
  const schritte: Schritt[] = [
    { key: SUCHFRAGE, kind: "text", target: "suchfeld", halt: 0.2 },
    { key: "Treffer", kind: "key", target: "liste", halt: 0.8, aktion: async () => {
      const namen = await aufTreffer(cdp);
      const grund = rangUrteil(namen);
      erwarte(grund === null, `Rangfolge: ${grund}`);
      dauer = await wartezeit(cdp);
      await ganzDrin(cdp, box, TREFFER, 5);
      await merke("treffer", `${V(TREFFER)}[0]`);
      await merke("liste", `${V(".vault-rag-search-results")}[0]`);
    } },
    { key: "Klick", kind: "key", target: "treffer", halt: 0.8, aktion: async () => {
      const name = (await treffernamen(cdp, NAMEN))[0] as string;
      const r = await merke("treffer", `${V(TREFFER)}[0]`);
      const p = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      klicks.push({ key: "Klick", x: Number(((p.x - box.x) / box.width).toFixed(4)), y: Number(((p.y - box.y) / box.height).toFixed(4)) });
      await klick(cdp, p.x, p.y);
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1, buttons: 0 });
      await warte(cdp, `return app.workspace.getActiveFile()?.basename === ${JSON.stringify(name)} && app.workspace.getMostRecentLeaf(app.workspace.rootSplit).view.contentEl.innerText.length > 20;`, `Klick auf „${name}“ öffnet die Notiz nicht`);
      await sleep(600);
      await merke("notiz", `app.workspace.getMostRecentLeaf(app.workspace.rootSplit).view.contentEl`);
    } },
  ];
  const dpr = await cdp.evaluate<number>("return window.devicePixelRatio;");
  const herk: Record<string, unknown> = { ...herkunft, license: "AGPL-3.0-or-later", theme: "Standard dunkel (Obsidian)", zoom: 1, inhalt: NOTIZEN, modell: EMBEDDING_MODELL, endpunkt: "Ollama, lokal", modell_vorgeladen: true, prompt: SUCHFRAGE, klicks, stellen };
  const ergebnis = await aufnehmen(cdp, SEQUENZ.name, schritte, { outDir: join(OUT_DIR, SEQUENZ.name), modus: "schritt", clip: box, scale: SEQUENZ.dichte / dpr, anschlag: 0.1, vorhalt: 0.8, herkunft: herk });
  herk.wartezeit_ms = dauer;
  const schrift = await sequenzSchrift(cdp, NAMEN, ergebnis.pixel_je_css);
  console.log(`      · Wartezeit letzte Taste bis Treffer ${dauer} ms (400 ms Pause des Panels inbegriffen)`);
  return ergebnisSchreiben(join(OUT_DIR, SEQUENZ.name), { ...ergebnis, ...schrift });
}

/** Ohne Bilder: Rangfolge, Werte und Zeiten, damit Frage und Notizen vor den Aufnahmen feststehen. */
async function messung(cdp: Cdp, indexMs: number): Promise<void> {
  const befund: Record<string, unknown> = { modell: EMBEDDING_MODELL, index_ms: indexMs, oben_erlaubt: OBEN };
  const datei = join(ablage(), "messung.json");
  const schreibe = (): void => { mkdirSync(dirname(datei), { recursive: true }); writeFileSync(datei, `${JSON.stringify(befund, null, 2)}\n`); };
  const maengel: string[] = [];
  const probiere = async (name: string, lauf: () => Promise<unknown>): Promise<void> => {
    try { befund[name] = await lauf(); }
    catch (e) {
      befund[name] = { grund: (e as Error).message };
      if (e instanceof ErkennungsFehler) { schreibe(); throw e; }
      maengel.push(`${name}: ${(e as Error).message}`);
    }
    schreibe();
  };
  for (const frage of [SUCHFRAGE, ...ERSATZFRAGEN]) {
    await probiere(`frage: ${frage}`, async () => {
      const t0 = Date.now();
      const r = await cdp.evaluate<{ ok: boolean; reason?: string; hits?: { path: string; score: number }[] }>(`return await ${P}.api.search(${JSON.stringify(frage)}, { k: 12, minSim: 0 });`);
      erwarte(r.ok, `Suche: ${r.reason}`);
      const hits = (r.hits ?? []).map((h) => ({ name: h.path.replace(/^Notes\/|\.md$/g, ""), score: Number(h.score.toFixed(3)) }));
      return { ms: Date.now() - t0, urteil: rangUrteil(hits.map((h) => h.name)) ?? "gut", ueber_0_3: hits.filter((h) => h.score >= 0.3).length, hits };
    });
  }
  await probiere("getippt", async () => {
    await vorDerSuche(cdp);
    for (const z of SUCHFRAGE) { await tasteSenden(cdp, z); await sleep(100); }
    const namen = await aufTreffer(cdp);
    const grund = rangUrteil(namen);
    erwarte(grund === null, `Rangfolge: ${grund}`);
    return { wartezeit_ms: await wartezeit(cdp), namen };
  });
  await probiere("wortsuche", async () => { await grundzustand(cdp); await notiz(cdp, START_NOTIZ); await wortsuche(cdp, SUCHFRAGE); return "leer"; });
  await probiere("verwandt", async () => cdp.evaluate(`
    const eins = async (p) => ((await ${P}.api.related(p, { k: 12, minSim: 0 })).hits ?? []).map((h) => h.path + " " + h.score.toFixed(3));
    return { held: await eins(${JSON.stringify(HELD)}), lesen: await eins(${JSON.stringify(LESEN_NOTIZ)}), link: await eins(${JSON.stringify(LINK_NOTIZ)}) };
  `));
  await probiere("vorlage", async () => {
    await grundzustand(cdp, { smartApply: true });
    await notiz(cdp, BESPRECHUNG);
    await hub(cdp, "smart-apply");
    const wahl = await vorlagenWahl(cdp);
    erwarte(/meeting/i.test(wahl.gewaehlt), `vorgewählt: ${wahl.gewaehlt}`);
    return wahl;
  });
  console.log(JSON.stringify(befund, null, 2));
  console.log(`  Einzelwerte: ${datei}`);
  erwarte(maengel.length === 0, `Ergebnis nicht gut genug: ${maengel.join(" | ")}`);
}

// --- Lauf -----------------------------------------------------------------------

async function main(): Promise<void> {
  const aufnahmen = [...MOTIVE.filter((m) => !m.mobil).map((m) => m.name), SEQUENZ.name, ...MOTIVE.filter((m) => m.mobil).map((m) => m.name)];
  const namen = [...aufnahmen, "messung"];
  if (argv.includes("--list")) { console.log(namen.join("\n")); return; }
  const port = Number(flag("--port"));
  erwarte(Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 9222, "--port <1024-65535> ist Pflicht (Port der eigenen Zweitinstanz, nie 9222).");
  const nur = flag("--only")?.split(",");
  const unbekannt = (nur ?? []).filter((n) => !namen.includes(n));
  erwarte(unbekannt.length === 0, `Unbekanntes Motiv ${unbekannt.join(", ")}; bekannt: ${namen.join(", ")}`);
  const dran = namen.filter((n) => (nur ? nur.includes(n) : aufnahmen.includes(n)));
  const messen = dran.includes("messung");
  erwarte(!messen || dran.length === 1, "Der Messlauf läuft allein.");
  // Ein liegengebliebenes Bild eines früheren Laufs sähe nach Erfolg aus.
  for (const n of dran) for (const f of [`${n}.png`, `${n}.json`, ...(n === SEQUENZ.name ? [n] : [])]) rmSync(join(cwd(), OUT_DIR, f), { recursive: true, force: true });
  const build = buildHerkunft(join(pluginDir(), "main.js"), join(cwd(), "main.js"));
  erwarte(build.art === "deployt", `Der Vault trägt nicht den gebauten Stand (${build.art}): npm run build && npm run shots -- --setup`);
  await embeddingDa();

  const haenge = async (): Promise<Cdp> => {
    const c = await attachTo("workspace", port, REPO_NAME);
    erwarte(c, `Kein Obsidian-Fenster mit dem Vault "${REPO_NAME}" auf Port ${port}.`);
    await requireVisible(c);
    console.log(`Instanz: ${(await bereiteInstanzVor(c, { pluginIds: [PLUGIN_ID], nurVault: REPO_NAME, sprache: "en" })).hinweis}`);
    return c;
  };
  let cdp = await haenge();
  let entladen = (): void => undefined;
  let reicher: CorsDurchreicher | null = null;
  let fehler = 0;
  let mobil = false;
  const abbruch = (): void => { entladen(); exit(124); };
  process.once("SIGTERM", abbruch);
  try {
    erwarte(await cdp.evaluate<string>("return app.vault.adapter.basePath;") === vaultDir(), `Die Instanz auf Port ${port} hat nicht den Staging-Vault geöffnet`);
    // Der Messlauf schreibt keine Bilder; er darf auch mit unsauberem Baum laufen.
    const herkunft = messen ? null : await herkunftAus(cdp, cwd(), PLUGIN_ID);
    if (VORLAGEN.some((v) => v.modell && dran.includes(v.name))) {
      entladen = modellBereit();
      reicher = await corsDurchreicher({ ziel: "http://127.0.0.1:1234" });
      chatUrl = reicher.url;
    }
    const konfig = await cdp.evaluate<unknown[]>(`return ${JSON.stringify(KONFIG)}.map((k) => app.vault.getConfig(k) ?? null);`);
    const bereit = async (): Promise<void> => {
      await cdp.evaluate(`for (const [k, v] of [["showRibbon", false], ["readableLineLength", false], ["showInlineTitle", true], ["showViewHeader", false], ["livePreview", true], ["propertiesInDocument", "hidden"]]) app.vault.setConfig(k, v); return true;`);
      await dunkelBereit(cdp, { zoom: 1, schriftPx: 18 });
    };
    const zurueck = sichern();
    try {
      await bereit();
      await beispielvault(cdp);
      const indexMs = await indexBauen(cdp);
      console.log(`Index gebaut in ${Math.round(indexMs / 1000)} s`);
      for (const name of dran) {
        try {
          if (name === "messung") await messung(cdp, indexMs);
          else if (name === SEQUENZ.name) console.log(`  ✓ ${await sequenz(cdp, herkunft as Herkunft)}`);
          else {
            const motiv = MOTIVE.find((m) => m.name === name) as Motiv<Cdp>;
            if (motiv.mobil && !mobil) {
              mobil = true;
              cdp = await mobilEin(cdp, haenge, { dichte: DICHTE, breite: TELEFON.width, hoehe: TELEFON.height });
              geladen = "";
              await bereit();
            }
            console.log(`  ✓ ${await nimmMotiv(cdp, motiv, { outDir: OUT_DIR, dichte: DICHTE, herkunft: herkunft as Herkunft })}`);
          }
        } catch (e) {
          fehler++;
          console.log(`  ✗ ${name}: ${(e as Error).message}`);
          mkdirSync(ablage(), { recursive: true });
          await capture(cdp).then((b) => writeFileSync(join(ablage(), `${name}-fehler.png`), b)).catch(() => undefined);
          if (e instanceof ErkennungsFehler) {
            writeFileSync(join(ablage(), `${name}-unbekannt.html`), e.html);
            break; // Die übrigen Motive läsen mit demselben Fehler.
          }
        }
      }
    } finally {
      // Der Vault steht danach wieder so da wie nach `shots --setup`.
      try {
        await dialogeZu(cdp).catch(() => undefined);
        await cdp.evaluate(`window.__suche?.wache.disconnect(); app.workspace.detachLeavesOfType(${JSON.stringify(HUB)}); return true;`);
        await aus(cdp);
        // Zurückgelegt wird auch dann, wenn noch geschrieben wird; der Lauf bleibt dabei rot.
        await vaultRuhig().catch((e: Error) => { fehler++; console.log(`  ✗ ${e.message}`); });
        zurueck();
        await cdp.evaluate(`
          const werte = ${JSON.stringify(konfig)};
          ${JSON.stringify(KONFIG)}.forEach((k, i) => app.vault.setConfig(k, werte[i] ?? undefined));
          document.getElementById("listing-ohne-rand")?.remove();
          app.updateTheme();
          await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});
          return true;
        `);
        if (mobil) await mobilAus(cdp);
      } catch (e) {
        fehler++;
        console.log(`  ✗ Vault steht nicht wieder wie vorher: ${(e as Error).message}`);
      }
    }
  } finally {
    await reicher?.close();
    entladen();
    process.removeListener("SIGTERM", abbruch);
    cdp.close();
  }
  if (fehler > 0) throw new Error(`${fehler} Motiv(e) offen`);
  if (!messen) console.log("\nJetzt die Bilder ANSEHEN.");
}

main().then(() => exit(0), (e: Error) => { console.error(e.message); exit(1); });

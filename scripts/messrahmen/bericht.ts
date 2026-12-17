/** Der Bericht eines Messlaufs als Markdown (für das Cockpit) und als JSON (für den Vergleich zweier Läufe). */
import { tabelle, TEIL_NAME, type Urteil } from "./kern";
import type { Arm, Einstellungen, MesslaufErgebnis } from "./messlauf-lib";

export interface BerichtKopf {
  datum: string;
  indexModell: string;
  indexGebaut: string;
  zeilen: number;
  dim: number;
  dateiBytes: number;
  matrixBytes: number;
  ramBytes: number;
  endpunktModell: string | null;
  einstellungen: Einstellungen;
  arme: readonly Arm[];
  fragenAktiv: number;
  fragenGestrichen: number;
  paare: number;
  /** `null`: Index wie gelesen; Zahl: so viele Zeilen ohne Notiz im Vault für die Messung weggelassen */
  toteZeilenWeggelassen?: number | null;
}

/** Welcher Arm der Suche des Plugins entspricht: das Plugin setzt das Anfrage-Präfix seit Welle 45 (`obsidian/app.ts` queryModel), der Messlauf reicht der Fassade kein queryModel; nur ein Arm mit Präfix rechnet die Anfrage so wie das Plugin. */
export function armRolle(a: Arm): string {
  if (a.praefix === "") return "ohne Präfix: historischer Vergleich (Messung 2026-11-26), nicht die Suche des Plugins seit Welle 45";
  return "mit Präfix: so sucht das Plugin (Stand seit Welle 45)";
}

const mb = (b: number): string => `${(b / 1e6).toFixed(2).replace(".", ",")} MB`;

function urteilZeile(u: Urteil): string {
  const wort = u.bestanden === null ? "ungültig" : u.bestanden ? "bestanden" : "nicht bestanden";
  return `- ${wort} · ${TEIL_NAME[u.teil]} · ${u.arm} · ${u.id} · ${u.grund}`;
}

export function berichtMarkdown(k: BerichtKopf, e: MesslaufErgebnis): string {
  const s = k.einstellungen;
  const arme = k.arme.map((a) => `${a.name} (${a.praefix === "" ? "ohne Präfix" : `Präfix ${JSON.stringify(a.praefix)}`}; ${armRolle(a)})`).join("; ");
  return [
    `# Messlauf vault-rag ${k.datum}`,
    "",
    `- Index: ${k.zeilen} Zeilen, ${k.dim} Dimensionen, Modell \`${k.indexModell}\`, gebaut ${k.indexGebaut || "unbekannt"}${k.toteZeilenWeggelassen != null ? `; ${k.toteZeilenWeggelassen} tote Zeilen (Notiz fehlt im Vault) für die Messung weggelassen` : ""}`,
    `- Größe: Datei ${mb(k.dateiBytes)}, int8-Matrix ${mb(k.matrixBytes)}, Arbeitsgedächtnis float32 ${mb(k.ramBytes)}`,
    `- Endpunkt-Modell: ${k.endpunktModell === null ? "keins (nur Verwandte)" : `\`${k.endpunktModell}\``}`,
    `- Einstellungen: k ${s.k}, minSim ${s.minSim}, chatK ${s.chatK}, Ausschluss ${s.exclude.length === 0 ? "keiner" : s.exclude.map((x) => `\`${x}\``).join(", ")}`,
    `- Arme: ${arme}`,
    `- Fragen: ${k.fragenAktiv} aktiv, ${k.fragenGestrichen} gestrichen; Wikilink-Paare: ${k.paare}`,
    "",
    tabelle(e.zeilen),
    "",
    "Bestanden heißt: Suche und Verwandte mit der erwarteten Notiz unter den ersten 10, Chat-Kontext mit ihr in der automatischen Auswahl (höchstens chatK Notizen). MRR und Recall rechnen auf der Liste, die das Plugin zeigt; „ungültig“ zählt nicht mit.",
    "",
    "## Einzelurteile",
    "",
    ...e.urteile.map(urteilZeile),
    "",
  ].join("\n");
}

export function berichtJson(k: BerichtKopf, e: MesslaufErgebnis): string {
  return JSON.stringify({ kopf: k, zeilen: e.zeilen, urteile: e.urteile, faelle: e.faelle }, null, 1);
}

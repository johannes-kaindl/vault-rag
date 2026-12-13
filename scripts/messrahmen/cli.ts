/** Gemeinsames der Befehlszeilen-Skripte des Messrahmens: Argumente, Einstellungen des Plugins, Ausgabe-Dateien. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { DEFAULT_SETTINGS } from "../../src/vendor/kit-app/vault-retrieval/core/settings_core";
import { praefixAusArgument, qwen3Praefix, type Teil } from "./kern";
import type { Arm, Einstellungen } from "./messlauf-lib";

export function arg(name: string, vorgabe?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : vorgabe;
}
export function alleArgs(name: string): string[] {
  const aus: string[] = [];
  process.argv.forEach((a, i) => { if (a === `--${name}` && process.argv[i + 1] !== undefined) aus.push(process.argv[i + 1] ?? ""); });
  return aus;
}
export function schalter(name: string): boolean { return process.argv.includes(`--${name}`); }
export function pflicht(name: string, hilfe: string): string {
  const v = arg(name);
  if (v === undefined || v === "") { console.error(`--${name} fehlt. ${hilfe}`); process.exit(2); }
  return v;
}
export function zahlArg(name: string, vorgabe: number): number {
  const v = Number(arg(name, String(vorgabe)));
  if (!Number.isFinite(v)) { console.error(`--${name} ist keine Zahl`); process.exit(2); }
  return v;
}

/** `--arme` mit `--praefix`: die Anfrage-Arme `basis` und `praefix`. */
export function leseArme(vorgabe: string): Arm[] {
  const praefix = arg("praefix");
  const alle: Record<string, Arm> = { basis: { name: "basis", praefix: "" }, praefix: { name: "praefix", praefix: praefix === undefined ? qwen3Praefix() : praefixAusArgument(praefix) } };
  return (arg("arme", vorgabe) ?? vorgabe).split(",").map((a) => {
    const arm = alle[a.trim()];
    if (!arm) { console.error(`unbekannter Arm ${a} (bekannt: ${Object.keys(alle).join(", ")})`); process.exit(2); }
    return arm;
  });
}

/** `--schwelle-suche`, `--schwelle-verwandte`, `--schwelle-chat`. */
export function leseSchwellen(): Partial<Record<Teil, number>> {
  const aus: Partial<Record<Teil, number>> = {};
  for (const t of ["suche", "verwandte", "chat"] as const) if (arg(`schwelle-${t}`) !== undefined) aus[t] = zahlArg(`schwelle-${t}`, 10);
  return aus;
}

/** k, minSim, exclude und chatK: Vorgaben des Plugins (`DEFAULT_SETTINGS`), überschrieben von der `data.json` eines Vaults, wenn
 *  angegeben. Nur diese vier Felder werden gelesen. */
export function leseEinstellungen(datei?: string): Einstellungen {
  const e: Einstellungen = { k: DEFAULT_SETTINGS.k, minSim: DEFAULT_SETTINGS.minSim, exclude: [...DEFAULT_SETTINGS.exclude], chatK: DEFAULT_SETTINGS.chatK };
  if (!datei) return e;
  const d = JSON.parse(readFileSync(datei, "utf8")) as Record<string, unknown>;
  if (typeof d.k === "number") e.k = d.k;
  if (typeof d.minSim === "number") e.minSim = d.minSim;
  if (Array.isArray(d.exclude) && d.exclude.every((x) => typeof x === "string")) e.exclude = [...(d.exclude as string[])];
  if (typeof d.chatK === "number") e.chatK = d.chatK;
  return e;
}

/** Schreibt eine Ausgabedatei; nie in den Index-Ordner und, ohne `ueberschreiben`, nie über eine vorhandene Datei. */
export function schreibeAusgabe(pfad: string, inhalt: string, o: { indexOrdner?: string; ueberschreiben?: boolean } = {}): void {
  const abs = resolve(pfad);
  if (o.indexOrdner && (abs + sep).startsWith(resolve(o.indexOrdner) + sep)) throw new Error(`Ausgabe im Index-Ordner verweigert: ${pfad}`);
  if (!o.ueberschreiben && existsSync(abs)) throw new Error(`${pfad} gibt es schon (Johannes' Streichungen?). --ueberschreiben, wenn wirklich gewollt.`);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, inhalt);
}

/** Pfade im Index, die eine der Messdateien selbst sind (die Streichliste liegt im Vault und würde, einmal indiziert, jede ihrer Fragen
 *  auf Rang 1 beantworten): Präfixe für den Ausschluss. */
export function messdateienImIndex(indexPfade: readonly string[], dateien: readonly string[]): string[] {
  const abs = dateien.map((d) => resolve(d).split(sep).join("/"));
  return indexPfade.filter((p) => abs.some((a) => a.endsWith(`/${p}`)));
}

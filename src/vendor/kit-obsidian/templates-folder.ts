// vendored from obsidian-kit@0.136.0, src/obsidian/templates-folder.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { App } from "obsidian";
import { isRecord } from "../kit/is-record";
import { normalizeVaultDir } from "../kit/vault-path";

/** Der Vorlagenordner des eingebauten Plugins „Vorlagen“ (Templates), vault-relativ ohne Schrägstrich an den Rändern; `""`, wenn er nicht lesbar ist.
 *
 *  Gelesen wird `<configDir>/templates.json` über den öffentlichen `vault.adapter`, nicht über `app.internalPlugins`. Gemessen an Obsidian 1.15.1 (Pilot `uebersicht-mess`, 2026-12-05): die Datei trägt
 *  `{"folder": "…"}` (mit Schrägstrich, wie getippt), sie fehlt, solange nie etwas gesetzt wurde, und bleibt beim Abschalten des Plugins liegen. `""` heißt deshalb „nichts bekannt“, nicht „Vault-Wurzel“.
 *  Für Einstellungen nach der Regel „keine Doppelungen“ (E10): leer = Obsidians Ordner, der Platzhalter des Felds zeigt ihn. Wirft nie. */
export async function readTemplatesFolder(app: App): Promise<string> {
  try {
    const path = `${app.vault.configDir}/templates.json`;
    if (!(await app.vault.adapter.exists(path))) return "";
    const data: unknown = JSON.parse(await app.vault.adapter.read(path));
    const folder = isRecord(data) ? data.folder : undefined;
    return typeof folder === "string" ? normalizeVaultDir(folder.trim()) : "";
  } catch {
    return "";
  }
}

// vendored from obsidian-kit@0.178.0, src/apps/vault-retrieval/core/stored_settings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { isRecord } from "../../../kit/is-record";
import { parseNumeric } from "../../../kit/num";
import { boolOr, isString, stringOr } from "../../../kit/read-value";
import { validateSettings, type SettingsSchema } from "../../../kit/settings_schema";
import { SETTINGS_LAYOUTS } from "../../../kit/shared-settings";
import { DEFAULT_SETTINGS, type ReformatPreset, type VaultRagSettings } from "./settings_core";

/** Prüft die einfachen Felder von `data.json` beim Laden. Ein lesbarer Wert kommt unverändert heraus, auch außerhalb der Reglergrenzen (`k: 100` von Hand wirkt weiter);
 *  ein unlesbarer wird die Vorgabe, und sein Schlüssel steht in `dropped`, damit der Lader ihn meldet.
 *
 *  Nur ein Teil der Schlüssel, deshalb neben `mergeSettings` und nicht an seiner Stelle: Dieses behält unbekannte Schlüssel, `validateSettings` verwirft sie. {@link OWN_READER}
 *  nennt die Felder, die ihren eigenen Leser haben. */

/** `undefined` heißt unlesbar. `partial` meldet einen Wert, der nur zum Teil lesbar war. */
type Reader<V> = (raw: unknown, partial: () => void) => V | undefined;

/** Felder mit eigenem Leser im Lader (`readSettings`): Geheimnis-Kennungen, Endpunkt-Listen, Wahlen, Anfrage-Block, Prompts, Verlauf, Pause, Statusleiste. */
export const OWN_READER = [
  "embeddingEndpoints", "chatEndpoints", "embeddingChoice", "chatChoice", "functions", "request", "reformatPrompts",
  "vaultSalt", "mcpToken", "mcpTokenSecretId", "mcpTokenPreviousSecretId", "chatFolder", "chatKeep", "embedThrottle", "showStatusBar",
] as const satisfies readonly (keyof VaultRagSettings)[];

type CheckedKey = Exclude<keyof VaultRagSettings, typeof OWN_READER[number]>;

const text: Reader<string> = (raw) => stringOr(raw, undefined);
const flag: Reader<boolean> = (raw) => boolOr(raw, undefined);
const number: Reader<number> = (raw) => parseNumeric(raw) ?? undefined;
const among = <V extends string>(allowed: readonly V[]): Reader<V> => (raw) => allowed.find((v) => v === raw);

/** Pfad-Präfixe. Ein einzelner Text gilt als Liste mit einem Eintrag: Fiele `exclude: "Privat/"` auf die Vorgabe, läse der Index den Ordner ein, den der Nutzer ausnehmen wollte. */
const paths: Reader<string[]> = (raw, partial) => {
  if (isString(raw)) return raw.trim() === "" ? [] : [raw];
  if (!Array.isArray(raw)) return undefined;
  const list = raw.filter(isString);
  if (list.length < raw.length) partial();
  return list;
};

/** Eigene Umformatier-Funktionen. Ein Eintrag mit fehlendem Feld bleibt stehen (er wird nicht angeboten, `buildTransforms`, und lässt sich in der Liste ergänzen), sonst ginge
 *  beim nächsten Speichern seine Anweisung verloren. */
const presets: Reader<ReformatPreset[]> = (raw, partial) => {
  if (!Array.isArray(raw)) return undefined;
  const list = raw.filter(isRecord).map((p, i): ReformatPreset => ({
    ...p,
    id: isString(p.id) && p.id !== "" ? p.id : `stored-${i + 1}`,
    title: isString(p.title) ? p.title : "",
    prompt: isString(p.prompt) ? p.prompt : "",
  }));
  if (list.length < raw.length) partial();
  return list;
};

const READERS: { readonly [K in CheckedKey]: Reader<VaultRagSettings[K]> } = {
  k: number, minSim: number, debounceMs: number, chatK: number, contextCharBudget: number, smartApplyMaxTokens: number, linkK: number, linkMinSim: number, mcpPort: number,
  indexDir: text, chatSystemPrompt: text, templateDir: text, linkHeading: text, linkField: text,
  hideIndexFolder: flag, enterSends: flag, allowObsidianLinks: flag, allowLocalImages: flag, smartApplyEnabled: flag, reformatPreview: flag, endpointNotices: flag, integratorEnabled: flag, mcpEnabled: flag, excludeUnconfirmed: flag,
  exclude: paths, integratorFolders: paths,
  reformatPresets: presets,
  chatInputPosition: among(["bottom", "top"]),
  settingsLayout: among(SETTINGS_LAYOUTS),
  smartApplyDefaultMode: among(["deterministisch", "additiv"]),
  linkTarget: among(["section", "frontmatter"]),
};

export const CHECKED_KEYS = Object.keys(READERS) as CheckedKey[];

export function readStoredFields(raw: unknown): { fields: Pick<VaultRagSettings, CheckedKey>; dropped: string[] } {
  const dropped: string[] = [];
  const defaults = Object.fromEntries(CHECKED_KEYS.map((k) => [k, DEFAULT_SETTINGS[k]])) as Pick<VaultRagSettings, CheckedKey>;
  const schema = Object.fromEntries(CHECKED_KEYS.map((key) => [key, (value: unknown, fallback: unknown): unknown => {
    let partial = false;
    const read = (READERS[key] as Reader<unknown>)(value, () => { partial = true; });
    if (value !== undefined && (partial || read === undefined)) dropped.push(key);
    return read ?? fallback;
  }])) as SettingsSchema<typeof defaults>;
  return { fields: validateSettings(defaults, raw, schema), dropped };
}

// vendored from obsidian-kit@0.173.0, src/obsidian/adopt-profile.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** adopt-profile — die Einstellungszeile „Werte ins Modellprofil übernehmen“: auf ausdrücklichen Klick kopiert ein Plugin seine eigenen Werte (Kontextfenster, Antwortlänge, Denkstufe) in das
 *  Profil des gerade gewählten Modells beim LLM Endpoint Manager. Nichts wird verschoben oder überschrieben (`adoptProfile`: nur was das Profil offen lässt), und von selbst entsteht kein Profil,
 *  weil Profile für alle Plugins gelten (Entscheidung Johannes 2026-12-30). Deshalb gehören nur selbst gesetzte Werte hinein (keine unveränderten Vorgaben, die bremsten sonst andere Plugins);
 *  gibt es keinen, keinen Manager mit `adoptProfile` oder kein gewähltes Modell, gibt es die Zeile nicht. */
import { Notice, type App, type Setting } from "obsidian";
import { findEndpointManager } from "./endpoint-source";
import { managerProfile } from "../kit/endpoint-source";
import { errorMessage } from "../kit/error-message";
import type { ModelProfileValues } from "../kit/model-profiles";

const TEXTS = {
  en: {
    name: "Copy into model profile",
    desc: (model: string, values: string) => `Copies ${values} into the profile of “${model}” in the LLM Endpoint Manager. The profile applies to every plugin that uses this model. Values it already has stay.`,
    button: "Copy",
    done: (profile: string, fields: string) => `Copied into profile “${profile}”: ${fields}.`,
    nothing: (profile: string) => `Profile “${profile}” already has these values.`,
    failed: (why: string) => `Copying into the profile failed: ${why}`,
    fields: { contextWindow: "context window", maxTokens: "answer length", thinking: "thinking level" } as Record<string, string>,
  },
  de: {
    name: "Ins Modellprofil übernehmen",
    desc: (model: string, values: string) => `Kopiert ${values} ins Profil von „${model}“ im LLM Endpoint Manager. Das Profil gilt für alle Plugins, die dieses Modell nutzen. Was es schon festlegt, bleibt.`,
    button: "Übernehmen",
    done: (profile: string, fields: string) => `Ins Profil „${profile}“ übernommen: ${fields}.`,
    nothing: (profile: string) => `Das Profil „${profile}“ hat diese Werte schon.`,
    failed: (why: string) => `Übernehmen ins Profil ging nicht: ${why}`,
    fields: { contextWindow: "Kontextfenster", maxTokens: "Antwortlänge", thinking: "Denkstufe" } as Record<string, string>,
  },
};

export interface AdoptProfileOptions {
  app: App;
  /** Die Namen des gewählten Modells: erst der gewählte (Alias), dann der gesendete; leer, solange keines feststeht. */
  models: () => readonly string[];
  /** Nur was der Nutzer selbst gesetzt hat; gelesen beim Zeichnen und beim Klick. */
  values: () => ModelProfileValues;
  lang: string;
}

/** Das Modell, in dessen Profil geschrieben wird: das, dessen Profil heute gilt, sonst der erste Name. */
function adoptTarget(app: App, names: readonly string[]): string {
  const manager = findEndpointManager(app);
  return names.find((n) => n !== "" && managerProfile(manager, n) !== undefined) ?? names.find((n) => n !== "") ?? "";
}

function described(values: ModelProfileValues, lang: string): string {
  const t = lang === "de" ? TEXTS.de : TEXTS.en;
  return Object.entries(values).flatMap(([field, value]) => (typeof value === "number" || typeof value === "string" ? [`${t.fields[field] ?? field} ${value}`] : [])).join(", ");
}

/** Ob es die Zeile geben soll: ein Manager mit `adoptProfile` ist da, ein Modell steht fest und es gibt etwas Eigenes zu übernehmen. */
export function canAdoptProfile(o: Pick<AdoptProfileOptions, "app" | "models" | "values">): boolean {
  return typeof findEndpointManager(o.app)?.adoptProfile === "function" && o.models().some((n) => n !== "") && Object.keys(o.values()).length > 0;
}

/** Übernimmt und sagt mit einer Notice, was geschrieben wurde. Wirft nicht: der Manager ist ein fremdes Plugin. */
export async function adoptIntoProfile(o: AdoptProfileOptions): Promise<void> {
  const t = o.lang === "de" ? TEXTS.de : TEXTS.en;
  const model = adoptTarget(o.app, o.models());
  const manager = findEndpointManager(o.app);
  if (model === "" || typeof manager?.adoptProfile !== "function") return;
  try {
    const r = await manager.adoptProfile(model, o.values());
    if ("error" in r) { new Notice(t.failed(r.message ?? r.error)); return; }
    const name = r.profile.name || model;
    new Notice(r.filled.length > 0 ? t.done(name, r.filled.map((f) => t.fields[f] ?? f).join(", ")) : t.nothing(name), 10000);
  } catch (e) {
    new Notice(t.failed(errorMessage(e)));
  }
}

/** Zeichnet Name, Beschreibung und Knopf in eine vorhandene Einstellungszeile. */
export function applyAdoptProfileSetting(setting: Setting, o: AdoptProfileOptions): void {
  const t = o.lang === "de" ? TEXTS.de : TEXTS.en;
  setting.setName(t.name).setDesc(t.desc(adoptTarget(o.app, o.models()), described(o.values(), o.lang)));
  setting.addButton((b) => { b.setButtonText(t.button).onClick(() => { void adoptIntoProfile(o); }); });
}

/** Der Name der Zeile, für die deklarative Definition (Suche in den Einstellungen). */
export function adoptProfileSettingName(lang: string): string {
  return lang === "de" ? TEXTS.de.name : TEXTS.en.name;
}

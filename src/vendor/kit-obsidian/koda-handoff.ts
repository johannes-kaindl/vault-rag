// vendored from obsidian-kit@0.168.0, src/obsidian/koda-handoff.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Der Knopf „In Koda weiterreden“ (Vertrag `pure/koda-handoff-source`). Er erscheint nur, wenn Koda geladen ist und es etwas zu übergeben gibt. */
import { Notice } from "obsidian";
import { readPluginApi } from "./plugin-api";
import { isKodaHandoffApi, KODA_PLUGIN_ID, type KodaHandoffApi } from "../kit/koda-handoff-source";

export interface KodaHandoffButtonOptions {
  app: unknown;
  lang: "de" | "en";
  /** Name des übergebenden Plugins. */
  from: string;
  /** Der Text der Übergabe, beim Klick frisch gelesen; leer: der Knopf bleibt verborgen. */
  text: () => string;
  /** Siehe `KodaHandoffInput.paths`; wer keine Notizen ans Modell gibt, liefert `[]`. */
  paths?: () => string[] | undefined;
}

export interface KodaHandoffButton {
  el: HTMLButtonElement;
  /** Nach jeder Änderung des Gesprächs rufen: zeigt oder verbirgt den Knopf. */
  update(): void;
}

const LABEL = { de: "In Koda weiterreden", en: "Continue in Koda" };
const FAILED = { de: "Koda konnte das Gespräch nicht übernehmen.", en: "Koda could not take over the conversation." };
export const KODA_HANDOFF_CSS = `.okit-koda-handoff { align-self: flex-start; } .okit-koda-handoff.is-hidden { display: none; }`;

const readApi = (app: unknown): KodaHandoffApi | null => readPluginApi(app, KODA_PLUGIN_ID, isKodaHandoffApi);

export function buildKodaHandoffButton(parent: HTMLElement, opts: KodaHandoffButtonOptions): KodaHandoffButton {
  const el = parent.createEl("button", { cls: "okit-koda-handoff", text: LABEL[opts.lang] });
  const update = (): void => { el.toggleClass("is-hidden", readApi(opts.app) === null || opts.text() === ""); };
  el.addEventListener("click", () => {
    const api = readApi(opts.app);
    const text = opts.text();
    if (api === null || text === "") return update();
    const paths = opts.paths?.();
    void api.openChat({ from: opts.from, text, ...(paths ? { paths } : {}) })
      .then((r) => { if (!r.ok) new Notice(FAILED[opts.lang]); })
      .catch(() => { new Notice(FAILED[opts.lang]); });
  });
  update();
  return { el, update };
}

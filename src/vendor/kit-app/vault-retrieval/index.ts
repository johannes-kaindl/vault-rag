// vendored from obsidian-kit@0.136.0, src/apps/vault-retrieval/index.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Vault Retrieval als App im Kit (Welle 42): Index über den Vault (Embeddings über den konfigurierten Endpunkt), verwandte Notizen, semantische Suche, Chat mit Kontext, Smart Apply, Umformatieren,
 *  Verlinkungs-Vorschläge, Einstellungs-Tab, Befehle, Obsidian-CLI, MCP-Server und die Plugin-API (Kit-Vertrag `tool-provider`). Das Plugin trägt nur noch Manifest, `main.ts` (`extends Plugin`, ruft
 *  `mountVaultRetrieval`), `styles.css` (Kopie von `VAULT_RETRIEVAL_CSS` aus `./css`, nicht aus diesem Index), Doku, den GUI-Smoke und den Messrahmen; vendort wird `src/apps/vault-retrieval/` über
 *  `tools/kit-sync` nach `src/vendor/kit-app/vault-retrieval/`. Kein Export über das Haupt-Barrel.
 *
 *  Die Naht für Nachbar-Plugins und Treiber bleibt, wie sie am Plugin war: `plugin.api`, `plugin.settings`, `plugin.saveSettings()`, die Bedien-Methoden und die Prüfnähte des GUI-Smoke ({@link SEAM}). */
import type { Plugin } from "obsidian";
import { VaultRetrievalApp } from "./obsidian/app";

export { VAULT_RETRIEVAL_STRINGS, VAULT_RETRIEVAL_STRINGS_EN, VAULT_RETRIEVAL_STRINGS_DE } from "./strings";
export { VaultRetrievalApp } from "./obsidian/app";
export type { VaultRetrievalApi } from "./core/plugin_api";

/** Die Namen, unter denen die Verdrahtung am Plugin-Objekt sichtbar bleibt. Am Plugin standen sie als Felder und Methoden (auch `private`, zur Laufzeit sichtbar); Nachbar-Plugins lesen `api`,
 *  der GUI-Smoke, die README-Aufnahme und die Messwerkzeuge rufen die übrigen. */
export const SEAM = [
  "settings", "api",
  "acceptLink", "activeChatEndpoint", "activeEmbeddingEndpoint", "applyEmbeddingResolution", "applyLinkNow", "backupNames", "backupsRoot", "captureSelection", "chatClient", "chatModelInUse",
  "chatResolvedHook", "drainPending", "emb", "embedAfterQuiet", "embedCounter", "embeddingModelInUse", "embeddingPaused", "embeddingProgress", "ensureMcpToken", "index", "indexDelta",
  "indexOpsRunning", "integratorPanel", "integratorStore", "listBackups", "liveIndexer", "llm", "loadIndex", "maybeReload", "mcpTokenInFile", "openHub", "pendingQueue", "proposeFor",
  "reformatPanel", "refreshChatArchive", "refreshIndexFolderHiding", "refreshReformatTransforms", "refreshSmartApplyRanking", "reindexVault", "resolveAndReconnectChat",
  "resolveAndReconnectEmbedder", "rotateMcpToken", "saveIntegratorStore", "saveRequestSettings", "saveSettings", "setEmbeddingPaused", "setStatusBarVisible", "statusBar", "swapNoteText",
  "sweepDeadRows", "vaultMarkdownPaths",
] as const;

/** Legt je Name aus {@link SEAM} eine Durchreiche ans Plugin-Objekt: Lesen liefert das Feld der App (eine Methode an die App gebunden), Schreiben setzt es dort. */
function exposeSeam(plugin: Plugin, app: VaultRetrievalApp): void {
  const target = app as unknown as Record<string, unknown>;
  const props: PropertyDescriptorMap = {};
  for (const name of SEAM) {
    props[name] = {
      get: (): unknown => {
        const value = target[name];
        return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(app) : value;
      },
      set: (value: unknown): void => { target[name] = value; },
      configurable: true,
    };
  }
  Object.defineProperties(plugin, props);
}

/** Baut die App, hängt das Entladen als erste Abmeldung an (es läuft damit nach allen anderen, wie `onunload` am Plugin) und legt die Naht ans Plugin; geladen ist damit noch nichts. */
export function attachVaultRetrieval(plugin: Plugin): VaultRetrievalApp {
  const app = new VaultRetrievalApp(plugin);
  plugin.register(() => { app.onunload(); });
  exposeSeam(plugin, app);
  return app;
}

/** Aufrufort: `onload`. Rückgabe ist die App (Zustand) für den Verdrahtungstest. */
export async function mountVaultRetrieval(plugin: Plugin): Promise<VaultRetrievalApp> {
  const app = attachVaultRetrieval(plugin);
  await app.onload();
  return app;
}

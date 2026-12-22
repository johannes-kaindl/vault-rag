// vendored from obsidian-kit@0.160.0, src/pure/vault-retrieval-source.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Öffentlicher Vertrag der Plugin-API von `vault-retrieval` (vault-rag): EINE Quelle für Anbieter und Abnehmer, Muster `pure/endpoint-source`.
 *  Träger: vault-retrieval `core/plugin_api.ts` (Anbieter, Vorlage), koda-agent `core/tools/retrieval.ts` und `obsidian/retrieval.ts`
 *  (Abnehmer). Angeglichen ohne Grund zur Abweichung: koda deklarierte eine Teilmenge (`ApiStatus` ohne `reindexing`/`paused`, kein
 *  `proposeLinks`/`applyLink`), seit beide im Kit liegen ist das nur noch eine zweite Kopie. Das Lesen aus `app.plugins` bleibt beim
 *  Abnehmer: `readPluginApi(app, VAULT_RETRIEVAL_PLUGIN_ID, isVaultRetrievalApi)`, bei jedem Gebrauch frisch. */
import type { ToolProviderApi } from "./tool-provider";

export const VAULT_RETRIEVAL_PLUGIN_ID = "vault-retrieval";
/** Wird bei jeder brechenden Änderung erhöht; ein zusätzliches Feld oder eine zusätzliche Methode ändert die Form nicht. */
export const VAULT_RETRIEVAL_API_VERSION = 1;

export interface VaultRetrievalHit {
  /** Vault-relativer Pfad der Notiz. */
  path: string;
  /** Roher Cosinus-Ähnlichkeitswert, ungerundet: die Darstellung entscheidet der Abnehmer. */
  score: number;
}

/** Erwartbare Zustände sind Werte, keine Ausnahmen. `reason` ist ein maschinenlesbarer Code ohne übersetzten Text, die Formulierung gehört
 *  dem Aufrufer. */
export type VaultRetrievalResult =
  | { ok: true; hits: VaultRetrievalHit[] }
  | { ok: false; reason: "no-index" }
  | { ok: false; reason: "offline" }
  /** Der Nutzer hat das Embedding pausiert: `search` fragt kein Modell, `related` bleibt verfügbar. */
  | { ok: false; reason: "paused" }
  | { ok: false; reason: "not-indexed"; path: string };

export interface VaultRetrievalStatus {
  apiVersion: number;
  /** Ein Index ist geladen und benutzbar. Sagt nichts über die Erreichbarkeit des Embedding-Endpunkts und nichts über die Aktualität:
   *  während eines Voll-Reindex bleibt der bisherige Index geladen. */
  indexed: boolean;
  /** Zahl der indexierten Notizen (0 ohne Index). */
  noteCount: number;
  /** Ein Voll-Reindex läuft, `indexed` und `noteCount` beziehen sich noch auf den bisherigen Stand. Bewusst ein Boolean und keine
   *  Fortschrittszahl. Ältere Plugin-Fassungen liefern `undefined` (additiv, ohne `apiVersion`-Bump). */
  reindexing: boolean;
  /** Embedding ist pausiert (je Rechner, alle Vaults). Synchron und netzfrei. Ältere Fassungen liefern `undefined`. */
  paused: boolean;
}

/** Je Anfrage überschreibbar. `exclude` fehlt absichtlich: die Ausschluss-Liste ist eine Nutzergrenze aus den Einstellungen. */
export interface VaultRetrievalOverrides {
  k?: number;
  minSim?: number;
}

export type VaultRetrievalLinkResult =
  /** `noteHash`: der Stand der Notiz, aus dem die Vorschläge gerechnet sind; an `applyLink` zurückgeben, dann schreibt es nur in diesen Stand. */
  | { ok: true; links: VaultRetrievalHit[]; noteHash: number }
  | { ok: false; reason: "no-index" | "not-indexed" | "nothing-new" | "disabled" };

export type VaultRetrievalApplyReason =
  | "disabled" | "excluded" | "not-found" | "unlinkable" | "block-scalar" | "not-a-list"
  | "frontmatter-unparseable" | "write-failed"
  /** Die Notiz hat sich seit `proposeLinks` geändert (nur mit `noteHash`): nichts geschrieben, neu vorschlagen. */
  | "stale";

export type VaultRetrievalApplyResult = { ok: true; changed: boolean } | { ok: false; reason: VaultRetrievalApplyReason };

/** Der volle Vertrag, den der Anbieter als `plugin.api` hinhängt. `version`, `tools` und `executeTool` sind der Werkzeug-Vertrag
 *  (`pure/tool-provider`): die lesenden Fähigkeiten als Werkzeuge, leer ohne Index. */
export interface VaultRetrievalApi extends ToolProviderApi {
  readonly apiVersion: number;
  /** Synchron und netzfrei. */
  status(): VaultRetrievalStatus;
  /** Freitext zu semantisch ähnlichen Notizen. Braucht einen erreichbaren Embedding-Endpunkt. */
  search(query: string, opts?: VaultRetrievalOverrides): Promise<VaultRetrievalResult>;
  /** Notizpfad zu verwandten Notizen. Offline aus dem Index, auch mobil. */
  related(path: string, opts?: VaultRetrievalOverrides): Promise<VaultRetrievalResult>;
  /** Verlinkungs-Kandidaten für eine Notiz, rein aus dem Index; legt nichts in die Inbox. */
  proposeLinks(path: string): Promise<VaultRetrievalLinkResult>;
  /** Schreibt EINEN Wikilink im eingestellten Modus, sofort und ohne Inbox. **Zusage des Aufrufers:** nur rufen, nachdem der Nutzer genau
   *  diesen Link bestätigt hat; wer die Methode einem Modell als Werkzeug anbietet, tut das nur als bestätigungspflichtig. Mit `noteHash`
   *  wird nur in diesen Stand geschrieben, sonst `stale`; ohne ihn gibt es keinen Hash-Guard. */
  applyLink(path: string, target: string, opts?: { noteHash?: number }): Promise<VaultRetrievalApplyResult>;
}

/** Was ein lesender Abnehmer voraussetzen darf: genau die Methoden, die `isVaultRetrievalApi` prüft. Spätere Zusätze sind optional. */
export type VaultRetrievalReadApi = Pick<VaultRetrievalApi, "apiVersion" | "search" | "related"> & {
  status(): Pick<VaultRetrievalStatus, "apiVersion" | "indexed" | "noteCount"> & Partial<Pick<VaultRetrievalStatus, "reindexing" | "paused">>;
};

/** Version und Form prüfen, nicht nur Vorhandensein: ein halb initialisiertes oder fremdes Objekt darf nicht bis in einen Aufruf rutschen. */
export function isVaultRetrievalApi(x: unknown): x is VaultRetrievalReadApi {
  if (typeof x !== "object" || x === null) return false;
  const o = x as Record<string, unknown>;
  return o.apiVersion === VAULT_RETRIEVAL_API_VERSION
    && typeof o.status === "function" && typeof o.search === "function" && typeof o.related === "function";
}

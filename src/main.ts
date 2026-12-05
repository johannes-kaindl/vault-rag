// Vault Retrieval — Einstieg. Das Plugin trägt nur Manifest, diese Verdrahtung und `styles.css`; alles andere ist die App `vault-retrieval` im obsidian-kit (`src/apps/vault-retrieval`), hier vendort nach
// `src/vendor/kit-app/vault-retrieval/`. Die App hängt ihre Naht (`api`, `settings`, Bedien-Methoden, `SEAM` im Index) an dieses Plugin-Objekt und das Entladen über `register`.
import { Plugin } from "obsidian";
import { mountVaultRetrieval } from "./vendor/kit-app/vault-retrieval";

export default class VaultRagPlugin extends Plugin {
  async onload(): Promise<void> {
    await mountVaultRetrieval(this);
  }
}

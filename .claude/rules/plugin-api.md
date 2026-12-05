---
paths:
  - "src/vendor/kit-app/vault-retrieval/core/plugin_api.ts"
  - "src/vendor/kit-app/vault-retrieval/core/tool_provider.ts"
  - "src/vendor/kit-app/vault-retrieval/core/retrieval_facade.ts"
  - "src/vendor/kit-app/vault-retrieval/core/embedding_pause.ts"
  - "src/vendor/kit-app/vault-retrieval/core/embed_counter.ts"
  - "src/vendor/kit-app/vault-retrieval/obsidian/cli_actions.ts"
  - "src/vendor/kit-app/vault-retrieval/*/mcp/**"
---

> Seit Welle 42 liegt der Code im obsidian-kit (`src/apps/vault-retrieval/`), hier nur vendort. `src/<datei>` unten meint die Datei dort (`main.ts` ist `obsidian/app.ts`).

# Plugin-API, CLI, Pause und MCP — Gotchas

Gotchas zu Pause-Zustand, CLI-Befehlen, MCP-Server und -Token (`src/embedding_pause.ts`, `src/cli_actions.ts`, `src/mcp/`).

- **Die CLI-Antworten sind Englisch und laufen bewusst nicht durch `t()`** (Vertrag code-kit `cli-contract`); `cli_actions.ts` steht deshalb in der Ausnahmeliste von `tests/i18n/no_german_ui.test.ts`. Die Datei zeichnet keine Oberfläche: UI-Text gehört nicht hinein. Ein Handler übersetzt nur; was er tut, liegt in der Plugin-API oder im `EmbeddingPause`-Kern (`plan`/`setPaused`).
- **`search` am CLI hat keine eigene Frist.** Die Erreichbarkeitsprüfungen sind auf 5 s begrenzt, die Embedding-Anfrage selbst (`requestUrl`, kein `requestTimeoutMs`) nicht.
- **Pause ist eine Entscheidung, kein Fehler — `paused` nie als `offline` anzeigen** (Spec 2026-09-17). Die Hülle `RetrievalFacade` (`retrieval_facade.ts`, Komposition statt Unterklasse, weil ein zusätzlicher Ergebnis-Zustand den Rückgabetyp der Kit-Basis erweitern würde) antwortet mit `{kind:"paused"}` VOR dem Ready-Check; Plugin-API `reason: "paused"` + `status().paused`, MCP-Klartext, Werkzeug-Anbieter `unavailable`/`detail: "paused"`, Such-Tab-Empty-State mit einem CTA. `handleModify` legt bei Pause in die Pending-Queue (vor `embedderReady`), der automatische Integrator-Auslöser ruht. `handleDelete`/`handleRename` brauchen kein Embedding und laufen weiter. Der Zustand liegt in `window.localStorage` (nicht `App#saveLocalStorage`: das ist je Vault, die knappe Ressource ist die Maschine).

- **Das MCP-Token liegt im Schlüsselbund, nicht in `data.json` (seit Welle 22, Kit `secret-value`).** `settings.mcpToken` ist nur der Speicherwert; `saveSettings()` schreibt `mcpTokenInFile` (`""`, solange der Schlüsselbund das Token hält). Jeder Weg, der Settings serialisiert, muss darüber laufen — wer `saveData(this.settings)` schriebe, trüge das Token beim nächsten Speichern zurück in die Datei (Smoke-Punkt „MCP-Token liegt im Schlüsselbund“, Mutationsprobe rot). Erzeugt wird nur bei leerem Stand (`ensureMcpToken`); der Schlüsselbund ist je Gerät, `data.json` wird synchronisiert: ein zweites Gerät erzeugt sein eigenes Token.

- **MCP-Server läuft in-Plugin (HTTP)** statt als separater stdio-CLI: desktop-only via `Platform.isMobile`-Gate, Loopback (`127.0.0.1`) + Bearer-Token, läuft nur solange Obsidian offen ist (kein eigenständiger Prozess); Spec im Vault-Cockpit unter `_SDD/`: `2026-07-09-mcp-server-design.md`.

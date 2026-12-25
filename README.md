# Vault Retrieval

> 🇬🇧 English · [🇩🇪 Deutsch](https://github.com/johannes-kaindl/vault-rag/blob/main/README.de.md)

**Retrieval over your own vault — related notes offline from a local index, semantic search through your embedding endpoint — plus grounded chat with the LLM endpoint you configure.**

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](https://github.com/johannes-kaindl/vault-rag/blob/main/LICENSE) [![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](https://github.com/johannes-kaindl/vault-rag/blob/main/LICENSE-DOCS) [![Release](https://img.shields.io/github/v/release/johannes-kaindl/vault-rag?label=release)](https://github.com/johannes-kaindl/vault-rag/releases) ![Platform](https://img.shields.io/badge/platform-Obsidian%201.16.2%2B%20·%20desktop%20%26%20mobile-7c3aed)

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/vault-rag/main/docs/images/hero-clip.webp" width="800" alt="A note with the search tab beside it: the question “why do I forget books” is typed, five notes appear ranked by similarity, and a click on the best match opens the note Reading workflow"></p>

Type a question in your own words and open the best match. Results appeared 0.5 s after the last key (embeddings: `qwen3-embedding:8b` in Ollama, Apple M5 Pro).

Vault Retrieval turns your notes into a searchable knowledge base. Related notes come straight from a local index and work offline. Semantic search ranks the same index on your device, but first sends your query to the embedding endpoint. The plugin keeps a small embedding index inside your vault, synced along with it and readable on every device, and answers three questions: *What else have I written about this? Where did I say something like that? What does my vault know about X?* Embedding and chat talk to whatever LLM endpoint you configure — one under your control, local or on your own network, by default. Point an endpoint at a hosted provider, and that traffic goes to them instead.

> **Interface language:** the UI follows Obsidian's own language setting — English by default, German when Obsidian is set to German. A handful of diagnostic strings (endpoint tooltips, Smart Apply guard details) are still German; they are being cleaned up.

## Features

Everything lives in **one sidebar view** (on a phone or tablet it opens as a tab in the main area, not in the drawer) with tabs: related notes, search, chat, reformat, plus Smart Apply once you enable it. Panels stay mounted, so a running chat stream or a pending Smart Apply survives switching tabs.

- **Related notes** — a side panel ranks the notes most similar to the one you're reading. Cosine similarity over a compact note-level index, computed on-device — works fully offline, including on mobile.
- **Semantic search** — find notes by *meaning*, not just keywords.

<img src="https://raw.githubusercontent.com/johannes-kaindl/vault-rag/main/docs/images/search.png" width="820" alt="The search tab: the query “how do I stop forgetting what I read” returns Spaced repetition and Reading workflow, neither of which contains those words">

- **Grounded RAG chat** — ask your vault a question and get an answer grounded in retrieved notes, streamed token-by-token from your chat LLM. An editable live-context panel shows exactly which notes feed the answer, with source chips that link back. Answers appear as Markdown while they are written, and a model row above the conversation switches model and thinking (the same row heads Smart Apply, where — with an LLM Endpoint Manager — it can also pick an endpoint of its own).

<img src="https://raw.githubusercontent.com/johannes-kaindl/vault-rag/main/docs/images/chat.png" width="820" alt="The chat tab: a streamed answer about keeping an index small, with the notes that ground it listed as clickable source chips below and in the live context panel">

- **Visible thinking, with an off switch** — for reasoning models, the live "💭 thinking" stream appears in a collapsible block above the answer and folds away once it arrives (and is never sent back into the conversation history). A toggle suppresses thinking when you want faster answers — via cross-server-portable hints — and a settings test tells you whether your model actually honours it.

<img src="https://raw.githubusercontent.com/johannes-kaindl/vault-rag/main/docs/images/thinking.png" width="820" alt="The chat tab with the Thoughts block expanded, showing the model working through the retrieved notes, and the Thinking toggle in the header">

- **Model capability hints** — settings show, best-effort, whether the selected chat model supports vision and/or thinking, so you can pick the right one. Each endpoint has an inline connection test, and the model pickers populate from the server.
- **Secrets stay out of the prompt** — before a chat, Smart Apply or reformat request leaves your machine, tokens, bearer headers, private-key blocks and similar secrets in the text are replaced by placeholders such as `[redacted-token-1]`. The model works on the placeholders, and you get your original text back — in the answer, in the Smart Apply result and in the reformat preview. The LLM Lab log shows the text that was actually sent.
- **Endpoints are a priority list you can see and change** — the first reachable endpoint wins, so the order matters. Each row states its own role in plain words (*active — this one is used* / *reachable — fallback N* / *not reachable — skipped* / *skipped — model does not match the index*), and one click moves any endpoint to the front. A reachable row with a model also shows the model's context length when the server names it (*Context: loaded N · max M tokens*). Reachable is not the same as in use, and now you can tell them apart without guessing.

<img src="https://raw.githubusercontent.com/johannes-kaindl/vault-rag/main/docs/images/endpoints.png" width="820" alt="Two embedding endpoint rows: the first marked active with a green check and the model's context length, the second marked unreachable with a red cross and a button to move it to the front">

- **Pause embedding** — one switch (command, setting or status-bar button) stops every embedding request on the device, so the model can stay unloaded; changes queue up and catch up on resume.
- **Live indexing** — notes are re-embedded on save; edits made offline queue up and catch up automatically on reconnect. A full **reindex** command builds the whole index from your vault, so you can start from nothing with just an embedding endpoint.
- **An index that defends itself** — the index is your data, and losing it costs an hour of re-embedding. So: writes that would shrink it are refused rather than performed, a truncated index (half-finished sync download) is detected on load and switches the plugin to read-only instead of overwriting good data, device-local backups are rotated automatically and can be restored from the command palette, and a **self-heal** command re-embeds only the notes the index is actually missing. It also defends against a subtler risk: an embedding index is tied to the model that built it, so an embedding endpoint with a different model is skipped automatically, and any write that would mix vectors from two models is refused — a deliberate model change needs a full reindex. Empty notes are never counted as missing.
- **Smart Apply — restructure a note into a template** *(opt-in)* — pick a template and your chat LLM reorganises a messy note into its sections, routing your *original* blocks under the right headings. In the default mode it adds nothing of its own; the mode *Additive* also suggests property values and short additions. A diff gate shows what moves where before you apply, and the body is rebuilt from your own bytes. Templates self-describe through `%%` guidance comments, a `# comment` behind a frontmatter key and the optional `smartapply_modus` key ([how-to](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/how-to/index.md#tell-the-model-what-a-template-means)), and a relevance-ranked template list (cosine over the same index — reusing the stored vectors, no re-embedding) preselects the best fit and updates live as you switch notes. Enable it under **Settings → Smart Apply**.

  > Properties of the note stay, also nested and multi-line ones and comments between them. If a property could not stay as it is, Smart Apply writes nothing and says which one and what to change.

<img src="https://raw.githubusercontent.com/johannes-kaindl/vault-rag/main/docs/images/smart-apply.png" width="820" alt="The Smart Apply diff gate before applying: a relevance-ranked template list with Meeting note preselected at 100 percent, and below it each block of the messy note shown under the heading it will move to, with 8 of 8 blocks assigned and nothing left over">

- **Reformat a selection** — select any block of text and run the reformat command (command palette or editor context menu) to reshape it. Mechanical transforms (transpose a table, table → list, wrap in a callout) apply instantly, no LLM involved. Shape-changing transforms (→ list, → prose, → table, → Mermaid diagram, or your own free-text instruction) stream a preview from your chat LLM that you review and can regenerate before applying (or insert the result straight away if you switch the preview off in the settings). The finished preview shows exactly the text that will be written, and **Copy** takes the same text to the clipboard. Every transform is also available from the reformat tab in the sidebar, which shows what is currently selected and greys the buttons out (with the reason) when it cannot run.

<img src="https://raw.githubusercontent.com/johannes-kaindl/vault-rag/main/docs/images/reformat.png" width="820" alt="The reformat preview: the original prose selection above, the generated Markdown table below, with Discard, Regenerate and Apply buttons">

## Requirements

- **Obsidian 1.16.2+** (desktop or mobile). The settings tab renders through Obsidian's native, searchable settings API.
- An **embedding endpoint** — an OpenAI-compatible server, local such as [Ollama](https://ollama.com), or a hosted provider if you add an API key — to build and maintain the index. Run the full-reindex command once and the plugin embeds your vault into `<vault>/_vaultrag/` itself; from then on notes are re-embedded on save. Alternatively, drop in an index produced by an external backend and synced with the vault — the format is the same.
- **Nothing else for related notes.** Once the index exists, they come straight from it — no server, no daemon, offline, including on mobile. **Semantic search** additionally needs the embedding endpoint to be reachable: every query is sent there to be embedded, and only the ranking runs on your device.
- For **chat**, **Smart Apply** and LLM-backed reformatting: an **OpenAI-compatible LLM endpoint** — a local server such as [LM Studio](https://lmstudio.ai), or a hosted provider if you add an API key. New to local LLMs? The **[local LLM setup guide](https://jkaindl.de/uplink/llm-setup/)** walks you through it. Configurable in settings — talks to whatever endpoint you configure, and reaches a third party only if an endpoint you chose is theirs.

## Install

### Community plugins (recommended)

**Settings → Community plugins → Browse**, search for **Vault Retrieval**, **Install**, **Enable**.

### Plugin catalog

The plugin is also available through the author's own catalog. Install [AnySource Sideloader](https://github.com/johannes-kaindl/anysource-sideloader), add the catalog `https://git.jkaindl.de/jkaindl/obsidian-catalog/raw/branch/main/catalog.json`, then install **Vault Retrieval** from it and enable it under **Settings → Community plugins**.

### Manual

Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/johannes-kaindl/vault-rag/releases), drop them into `<vault>/.obsidian/plugins/vault-retrieval/`, then enable **Settings → Community plugins → Vault Retrieval**.

### From source

```bash
git clone https://git.jkaindl.de/jkaindl/vault-rag
cd vault-rag
npm install
npm run build      # → main.js
# copy main.js, manifest.json, styles.css into <vault>/.obsidian/plugins/vault-retrieval/
```

## Usage

1. Point the **embedding endpoint** at your local server in settings, then run the full-reindex command from the command palette. (Skip this if you already have an index in `_vaultrag/`.)
2. Click the **layers** ribbon icon to open the sidebar. Open a note — the related-notes tab populates automatically.
3. Switch to the search tab to query the vault by meaning.
4. Switch to the chat tab, point the chat endpoint at your local LLM in settings, and ask away. Edit the live-context list to control which notes ground the answer.
5. *(Optional)* Enable **Smart Apply** in settings — it then appears as an extra tab. Pick a template from the relevance-ranked list and apply it to the active note; review the diff, then accept, re-generate, or pick another template.
6. Select a block of text, then run the reformat command from the command palette or the editor right-click menu — or use the reformat tab and click a transform. Mechanical ones apply immediately; LLM ones open a streamed preview to review before applying. Reformatting needs editing mode; in reading mode the buttons stay disabled and say so. If you edit the note while a preview is open, the replacement is refused rather than applied at the wrong spot.
7. *(Optional)* Enable the **Integrator** in settings — a sixth tab collects **link suggestions** for your notes. Run `Suggest links for active note`, or list folders in settings so notes there get suggestions automatically after each change (and `Suggest links for folders` runs over the backlog). **Accept** writes a wikilink into the note — into a section at the end (default heading `Verwandte Notizen`, editable) or into a frontmatter list property such as `related`, your choice; **Reject** remembers the target for that note. Nothing is written until you click, and nothing needs a language model: suggestions come straight from the index.

<img src="https://raw.githubusercontent.com/johannes-kaindl/vault-rag/main/docs/images/integrator.png" width="820" alt="The Integrator tab after one suggestion was accepted: the note on the left now ends in a Related notes section with the new link, and the tab on the right lists the remaining link suggestions per note with their similarity score and Accept and Reject buttons">

### Commands

The middle column is what you type in the command palette. On a German Obsidian, the commands appear under their German names instead.

| Command | In the command palette | What it does |
|---|---|---|
| Open sidebar (per tab) | `Open related notes` · `Open semantic search` · `Open vault chat` · `Open reformat` | Opens the sidebar on that tab |
| Reformat selection | `Reformat section` | Reshapes the current selection (see step 6) |
| Smart Apply on active note | `Open Smart Apply` | Restructures the active note into a template |
| Annotate a template (with Smart Apply enabled) | `Annotate template` | The model adds a `%%` hint per heading and a `# comment` per property; your text stays as it is (preview, undo) |
| Derive a template | `Derive template from notes` | Builds a template from the headings and properties of the notes with the same `type`, without a model |
| Integrator (opt-in) | `Open integrator` · `Suggest links for active note` · `Suggest links for folders` | Collects link suggestions; accept writes the link, reject remembers the target |
| Reindex vault | `Reindex vault` | Rebuilds the whole index from the vault |
| Complete the index | `Complete index (missing notes)` | Embeds only what the index is missing |
| Restore index backup | `Restore index from backup` | Restores a device-local index backup |

### Configuration

<a href="https://github.com/johannes-kaindl/vault-rag/blob/main/docs/images/settings.png"><img src="https://raw.githubusercontent.com/johannes-kaindl/vault-rag/main/docs/images/thumbs/settings.png" width="380" alt="The full settings tab, from search and live embedding through index robustness, MCP server and chat to Smart Apply"></a>

<sub>Click the preview for the full settings tab.</sub>

| Setting | What it does | Default |
|---|---|---|
| Embedding endpoint / model | Re-embeds notes on save; a fallback list, each row with its own model and optionally an API key | `http://localhost:11434` · `qwen3-embedding:8b` |
| Chat endpoint / model | LLM for RAG chat, Smart Apply and reformatting; same fallback-list shape as embedding | `http://localhost:1234` · `qwen3` |
| Index folder | Where the synced index lives. Cross-device sync (including iPhone) requires the Obsidian Sync option "Sync all other file types" | `_vaultrag` |
| Hide index folder in file explorer | Hides the index folder from the file explorer for a cleaner workspace (cosmetic; data and sync are unaffected) | on |
| Similarity / top-k | Retrieval thresholds | `0.3` · `20` |
| Excluded paths | Paths skipped by indexing (dot-folders are always skipped). Only this list counts: Obsidian's own “Excluded files” setting is not read | `Templates/`, `Archive/` |
| Progress in status bar | Shows embedding progress (`● indexed \| ⏳ pending`); revealed automatically during a reindex or a pause when switched off | on |
| Notice when the endpoint fails | Shows a notice when the endpoint for the search does not answer or cannot be used; the embedding status under “Connection” shows it either way | on |
| Debounce | How long after a save the note is re-embedded | `3000` ms |
| Pause between embedding requests | While the index is built, the plugin rests this many times the duration of the last request (0, 0.5, 1 or 2 ×) before sending the next, so a shared server (Ollama serves its embedding model one request at a time) stays free for short requests from other devices. A full reindex takes up to twice as long at 1 ×; 0 = no pause. Searches and chat questions are never delayed | `1 ×` |
| Preview before applying (model results) | Reformatting with the model shows the result in a window first. Off inserts a finished result straight away (a cut-off result or one that lost links still opens the preview) | on |
| Smart Apply | Off by default; enabling it adds the tab, the command and the template settings | off |
| Context budget | Max characters fed as context (ceiling follows the model window) | `12000` |
| Model requests | Collapsible section *Request*: what is sent per mode (chat, Smart Apply, reformat), overrides per model family, thinking level, last request and deviations; replaces the old temperature and thinking switches | by model family |
| Enter sends | On: Enter sends, Shift+Enter newlines · Off: reversed | on |

> **Endpoint tip:** enter the base URL *without* a trailing `/v1` — the plugin appends it. Both forms are accepted.
>
> **Windows:** if the plugin reports a server as unreachable although it is running, write `127.0.0.1` instead of `localhost` (for example `http://127.0.0.1:11434`). `localhost` can resolve to the IPv6 address `::1` first, where a server that listens on IPv4 only does not answer.

> **External providers:** any endpoint row may carry an API key and a model name, turning it into a hosted OpenAI-compatible provider (OpenRouter, Groq, Together, Mistral, OpenAI, …) that sits in the same fallback list as local servers. **Chat** and **embedding** endpoint keys are stored in Obsidian's keychain (**Settings → Keychain**), not in `data.json`, and do not travel with settings sync — enter them again on each device.

## How it works

The index in `<vault>/_vaultrag/` is a portable note-level **Matryoshka-256 int8 mini-index** — one 256-dimensional int8 vector per note, roughly 1.4 MB for a few thousand notes. Small enough to sync with the vault, which is the whole point: the plugin loads it and runs **brute-force cosine locally**, so retrieval works identically on every synced device — no daemon, no VPN, no on-device LLM. What does leave the device is text: each note you save goes to the **embedding endpoint** to be re-embedded, so does every search query, and chat, Smart Apply and LLM reformatting send their prompt and context to the **chat endpoint**. Both are endpoints you configure — by default ones under your control — and a third party receives any of it only if an endpoint you chose is theirs.

The plugin writes that index itself, as a single container file (`_vaultrag/index.bin`, CRC-checked on every load — one file instead of several means a sync service can never deliver a mixed generation), and reads any index in the same format (documented in the reference), whoever wrote it.

Architecture, module layout and contributor conventions live in [`AGENTS.md`](https://github.com/johannes-kaindl/vault-rag/blob/main/AGENTS.md).

## Documentation

Full guides live in [`docs/`](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/README.md) — start with the [documentation index](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/README.md). New here? → [Getting started](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/tutorial.md). Something not working? → [Troubleshooting](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/troubleshooting.md). The guides are organised along [Diátaxis](https://diataxis.fr):

| | |
|---|---|
| **[Tutorial](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/tutorial.md)** | From zero to your first related notes — start here |
| **[How-to guides](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/how-to/index.md)** | Chat setup, reformatting, Smart Apply, repairing an index, MCP, cross-device sync |
| **[Reference](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/reference/index.md)** | Every command, setting, default, MCP tool and the index format |
| **[Troubleshooting](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/troubleshooting.md)** | The exact message, its cause and the fix |
| **[Explanation](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/explanation/index.md)** | Why the index looks the way it does, and where its guarantees end |

## MCP server (use your index from Claude Code & other agents, desktop only)

The plugin's embedding index doubles as a retrieval backend for MCP clients (Claude Code, OpenClaw, …). An in-plugin HTTP server (Streamable HTTP, loopback-only) exposes six read-only tools:

| Tool | What it does | Needs endpoint? |
|---|---|---|
| `search` | Semantic search over the vault (query → `{path, score}` hits) | yes (embeds the query) |
| `related` | Notes related to a given note (straight from the index) | no — works offline |
| `read_note` | Full markdown text of a note (`.md` only, excludes respected) | no — works offline |
| `note_links` | Links out of and into a note, with counts | no — works offline |
| `orphan_notes` | Notes without any link, optionally in a folder | no — works offline |
| `central_notes` | The most connected notes of a topic or folder | only with a `query` |

Enable it in the plugin settings under "MCP-Server" (desktop only — the toggle and server are disabled on mobile). The server binds to `127.0.0.1` on a configurable port (default `8123`) and requires a Bearer token on every request. The settings section has a "copy command" button that generates the registration command for you; if the port is taken when you turn the server on, the next free one is used. E.g.:

```bash
claude mcp add --transport http vault-retrieval http://127.0.0.1:8123/mcp \
  --header "Authorization: Bearer <token>"
```

Configuration (endpoints, index folder, excludes) is read from the plugin's own settings — no separate config file. The server only runs while Obsidian is open and picks up index changes live (reloads whenever the plugin rewrites the index). One server instance per vault. The server never writes to your vault.

Note: `read_note` enforces exclude prefixes case-insensitively (safe on case-insensitive filesystems like APFS/NTFS), while `search`/`related` filter result paths case-sensitively — they expose only paths and scores, never content. `related` also refuses a note under an exclude prefix as its starting point (answer `not-indexed`).

## Plugin API (for other Obsidian plugins)

Retrieval is also available **inside Obsidian**, without the MCP server and without a network round trip. Any plugin can ask this one for semantic hits instead of building its own embedding index:

```js
const api = app.plugins.plugins["vault-retrieval"]?.api;   // undefined if not installed/enabled
if (api?.apiVersion === 1 && api.status().indexed) {
  const r = await api.search("what did I decide about the index format?");
  if (r.ok) for (const hit of r.hits) console.log(hit.path, hit.score);
  else console.log("unavailable:", r.reason);              // "no-index" | "offline"
}
```

| Member | Signature | Notes |
|---|---|---|
| `apiVersion` | `number` | `1`. Check it before relying on the shape of anything below. |
| `status()` | `{ apiVersion, indexed, noteCount }` | Synchronous and **network-free** — meant for "can I offer retrieval at all?". Says nothing about endpoint reachability; that would need a request. |
| `search(query, opts?)` | `Promise<Result>` | Text → semantically similar notes. Needs a reachable embedding endpoint. |
| `related(path, opts?)` | `Promise<Result>` | Note → related notes. Straight from the index: no network, works offline and on mobile. |
| `proposeLinks(path)` | `Promise<LinkResult>` | Link candidates for a note (Integrator, opt-in): index only, filtered for already-linked and rejected targets. **Computes only** — nothing lands in the inbox; the caller decides. The result carries a `noteHash` of the note it was computed from. |
| `applyLink(path, target, opts?)` | `Promise<ApplyResult>` | Writes **one** wikilink into the note in the configured mode (section or frontmatter property), immediately. With `{ noteHash }` from `proposeLinks` it writes only if the note is still in that state and answers `stale` otherwise; without it there is no stale guard. The caller has to let the user confirm the link before applying it. Idempotent: `changed: false` if the link is already there. |

`Result` is either `{ ok: true, hits: [{ path, score }] }` or `{ ok: false, reason }` with `reason` one of `"no-index"`, `"offline"` or `"not-indexed"` (the latter carries the `path`). **These calls never throw** — expected states are values, and `reason` is a machine-readable code, never translated prose, so the caller phrases its own message.

`LinkResult` is `{ ok: true, links: [{ path, score }] }` or `{ ok: false, reason }` with `reason` one of `"no-index"`, `"not-indexed"`, `"nothing-new"` or `"disabled"` (Integrator switched off). `ApplyResult` is `{ ok: true, changed }` or `{ ok: false, reason }` with `reason` one of `"disabled"`, `"excluded"`, `"not-found"`, `"unlinkable"`, `"block-scalar"`, `"not-a-list"`, `"frontmatter-unparseable"` or `"write-failed"`. These two exist so that something *outside* this plugin — a scheduled workflow, say — can automate linking; the plugin itself never writes unasked.

`opts` accepts `k` (number of hits) and `minSim` (similarity floor); both default to your settings. The **exclude list is not overridable** — it is a boundary you set, not a tuning knob for a third-party plugin. Scores are returned raw and unrounded; presentation is the caller's call.

This deliberately does **not** expose note reading or raw embedding vectors: a plugin can read the vault through Obsidian's own API, and vectors would tie callers to the index dimension, model and quantisation — internals this plugin needs to stay free to change.

*Status: the contract is versioned but young. Treat version 1 as experimental until a second consumer has confirmed its shape.*

## Command line

The plugin registers commands at the Obsidian command line interface (Obsidian 1.12.2 or newer, with the command line interface turned on in Obsidian's settings). Run them as `obsidian <command>`, or as `obsidian-shell run -- <command>` if you use obsidian-shell; to pick a vault, put `vault=<name>` in front of the command. Every command takes `format=json` and then answers with one JSON envelope (`ok`, `effect`, `paths`, `data` or `error.code`: `usage`, `not-found`, `refused`, `failed`). Read `ok` from the answer, not the exit code. The answers follow version 1 of the command contract (`contract: 1`).

| Command | Parameters | What it does, also outside `paths` |
|---|---|---|
| `vault-retrieval:status` | | Lists the commands and the state: index, notes, running reindex (`reindexing`, `reindex_done`, `reindex_total`), how the last one ended (`last_reindex`: `ok`, `incomplete`, `failed`, `cancelled`, or `never` if none has ended since the plugin loaded; during a run it still shows the one before), `paused`, `queued_notes`, index folder, embedding model. |
| `vault-retrieval:related` | `path=` or `file=` (else the active note), `limit=` (1 to 100, default 10), `min-similarity=` (-1 to 1) | Notes related to a note, read from the local index. No network. |
| `vault-retrieval:search` | `query=` (required), `limit=`, `min-similarity=` | Semantic search. Sends the query to your embedding endpoint and waits for its answer; that request has no deadline of its own. |
| `vault-retrieval:pause` | `dry-run` | Holds every embedding request. A setting of this machine, for all vaults on it; no vault file changes. |
| `vault-retrieval:resume` | `dry-run` | Lifts the pause. Notes that queued up are then embedded, and a reindex that was waiting goes on: this calls the endpoint and updates the index after the answer. The answer names the index folder in `data.writes_to` (not when nothing changes). |
| `vault-retrieval:reindex` | `overwrite` (required to run), `dry-run` | Starts a full reindex and answers at once (`effect: "started"`, no paths). The run then overwrites the files in the index folder, and a finished run keeps a backup in the plugin folder. |
| `vault-retrieval:reindex-cancel` | `dry-run` | Asks the running full reindex to stop; it ends at the next group of notes. It does not stop adding missing notes ("Complete index"); the command "Stop reindexing the vault" in Obsidian does. |

If the embedding endpoint stops answering during a reindex, the notes that failed keep their previous entry and are queued for a later try. Where that entry cannot be kept (the embedding model changed, or the index file cannot be read), nothing is written and the previous index stays in use; after a changed model, run the reindex again once the endpoint works. `status` then shows `last_reindex: "incomplete"`, or `"failed"` if no note could be embedded. After a reindex started inside Obsidian, a dialog then offers, if at least one note could be embedded, to write the rebuild without the failed notes (the default keeps the previous index); a run started from the command line never asks. If the endpoint does not answer before the run starts, `reindex` answers `failed` and changes nothing.

Examples, recorded against a throwaway vault with invented notes and a stand-in embedding endpoint (lists shortened with `…`):

```console
$ obsidian vault-retrieval:related path=probe/Rosen.md limit=3 min-similarity=0.2 format=json
{"contract":1,"ok":true,"command":"vault-retrieval:related","effect":"none","paths":[],"data":{"note":"probe/Rosen.md","active_note":false,"limit":3,"min_similarity":0.2,"hits":[{"path":"probe/Tulpen.md","similarity":0.5999999856314382},{"path":"viele/N22.md","similarity":0.22360679507255554},…]}}

$ obsidian vault-retrieval:related path=probe/Rosen.md limit=2 min-similarity=0.2
2 notes related to probe/Rosen.md.
0.600  probe/Tulpen.md
0.224  viele/N22.md

$ obsidian vault-retrieval:search "query=Rosen Garten Beet" limit=3 min-similarity=0.2 format=json
{"contract":1,"ok":true,"command":"vault-retrieval:search","effect":"none","paths":[],"data":{"query":"Rosen Garten Beet","limit":3,"min_similarity":0.2,"hits":[{"path":"probe/Rosen.md","similarity":0.7745966460639764},{"path":"probe/Tulpen.md","similarity":0.5163977640426509},…]}}

$ obsidian vault-retrieval:reindex format=json
{"contract":1,"ok":false,"command":"vault-retrieval:reindex","error":{"code":"refused","message":"\"vault-retrieval:reindex\" runs only with the switch overwrite; it would do this: Would start a full reindex: 43 notes embedded again with stub-embed, the index files are overwritten.","hint":"Add overwrite to run it, or dry-run to get the preview as an ordinary answer."},"data":{"notes":43,"model":"stub-embed","planned":{"effect":"started","paths":[]}}}

$ obsidian vault-retrieval:reindex overwrite format=json
{"contract":1,"ok":true,"command":"vault-retrieval:reindex","effect":"started","paths":[],"data":{"notes":43,"model":"stub-embed"}}

$ obsidian vault-retrieval:reindex-cancel format=json
{"contract":1,"ok":true,"command":"vault-retrieval:reindex-cancel","effect":"changed","paths":[],"state_only":true,"data":{"done":0,"total":43}}

$ obsidian vault-retrieval:pause format=json
{"contract":1,"ok":true,"command":"vault-retrieval:pause","effect":"changed","paths":[],"state_only":true,"data":{"paused":true,"was_paused":false}}

$ obsidian vault-retrieval:search query=Rosen format=json
{"contract":1,"ok":false,"command":"vault-retrieval:search","error":{"code":"refused","message":"embedding is paused on this machine, so no query is sent","hint":"Run vault-retrieval:resume first."}}
```

## Related

Image transcription (handwriting/screenshots → Markdown) lives in the sibling plugin **[image-to-markdown](https://github.com/johannes-kaindl/image-to-markdown)**.

If the **LLM Lab** plugin is installed, Vault Retrieval reports its LLM calls to it — chat, reformatting and Smart Apply — so you can review what was sent and what came back. Nothing is reported when that plugin is absent, and the endpoint test button is excluded by design.

## Contributing

Issues and pull requests are welcome on [Forgejo](https://git.jkaindl.de/jkaindl/vault-rag) (canonical; GitHub is a mirror). The project is test-driven — every change ships with tests (`npm test`), and larger features go through a brainstorm → spec → plan → TDD flow. See [`AGENTS.md`](https://github.com/johannes-kaindl/vault-rag/blob/main/AGENTS.md) for architecture and conventions.

## License

- **Code:** GNU Affero General Public License v3.0 or later ([`LICENSE`](https://github.com/johannes-kaindl/vault-rag/blob/main/LICENSE)). A commercial dual-license is available on request if the AGPL's copyleft doesn't fit your use case — see [`LICENSING.md`](https://github.com/johannes-kaindl/vault-rag/blob/main/LICENSING.md).
- **Documentation & text:** Creative Commons Attribution-ShareAlike 4.0 ([`LICENSE-DOCS`](https://github.com/johannes-kaindl/vault-rag/blob/main/LICENSE-DOCS)).

Copyright © 2026 Johannes Kaindl.

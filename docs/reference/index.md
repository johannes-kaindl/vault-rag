---
plugin: vault-retrieval
bereich: reference
summary: "Commands carry no default hotkeys — assign your own under Settings → Hotkeys."
---

# Reference

> **Diátaxis: Reference.** Information-oriented: what exists, what it is called, what the defaults are. For narrative see the [Tutorial](../tutorial.md) and [How-to guides](../how-to/index.md).

> **Interface language:** the UI follows Obsidian's language setting — English by default, German when Obsidian is set to German. Command and label strings below are the English ones.

## Commands

| Command | In the command palette | Notes |
|---|---|---|
| Open sidebar — related notes | `Open related notes` | Opens the hub on the related tab |
| Open sidebar — search | `Open semantic search` | |
| Open sidebar — chat | `Open vault chat` | |
| Start a new conversation | `Start new chat` | Only while the sidebar is open; same as the **New** icon in the chat (it asks first when *Keep past chats* is `0`) |
| Open a past chat | `Open past chats…` | Only while the sidebar is open and *Keep past chats* is above `0`; opens the list of saved chats |
| Open sidebar — reformat | `Open reformat` | |
| Reformat selection | `Reformat section` | Also in the editor context menu |
| Smart Apply on active note | `Open Smart Apply` | Only when Smart Apply is enabled |
| Annotate a template | `Annotate template` | Only when Smart Apply is enabled and a note is open; the note has to lie in the template folder |
| Derive a template from notes | `Derive template from notes` | Needs an open note with a `type` property and at least 3 notes of that type; no model |
| Reindex vault | `Reindex vault` | Full rebuild; needs the embedding endpoint |
| Complete the index | `Complete index (missing notes)` | Delta-only; embeds what is missing |
| Restore index backup | `Restore index from backup` | Picks from the kept snapshots (at most 23) |

Commands carry no default hotkeys — assign your own under **Settings → Hotkeys**.

## Ribbon and sidebar

One ribbon icon (**layers**) opens a single sidebar view containing all panels as tabs: related, search, chat, reformat, and Smart Apply when enabled. Panels stay mounted when you switch tabs, so a streaming answer or a pending Smart Apply is not thrown away.

## Settings

### Retrieval

| Setting | Effect | Default |
|---|---|---|
| Number of related notes | How many results the related/search panels return | `20` |
| Minimum similarity | Cosine floor below which hits are discarded | `0.3` |
| Excluded paths | Path prefixes skipped by indexing and retrieval. Only this list counts: Obsidian's own “Excluded files” setting is not read | `Templates/`, `Archive/` |

Dot-folders (`.obsidian/`, `.trash/`, …) are always skipped and need no exclude entry.

### Embedding

| Setting | Effect | Default |
|---|---|---|
| Embedding endpoints | OpenAI-compatible servers, local or hosted; each row has a connection test, an optional API key and its model (an index needs a named model, so the model list of an embedding row has no "server picks" entry) and shows the model's context length when the server names it. A candidate endpoint whose model doesn't match the index is skipped, and any write from a mismatched model is blocked rather than mixing vector spaces — see [Explanation → Why an endpoint's model has to match](../explanation/index.md#why-an-endpoints-model-has-to-match) | `http://localhost:11434` · `qwen3-embedding:8b` |
| Debounce | Debounce between saving a note and re-embedding it | `3000` ms |
| Pause between embedding requests | While the index is built, one batch at a time, then a rest of this multiple of that batch's duration (0, 0.5, 1 or 2 ×) before the next, so a shared Ollama (one slot for the embedding model) stays free for short requests from other devices. Applies to indexing only; searches, chat context and Smart Apply ranking are never delayed. 0 = no pause | `1 ×` |
| Embedding paused | Stops every embedding request on this device (all vaults): indexing, search, automatic chat context, Smart Apply ranking, MCP and plugin API. The model stays unloaded; changes to notes queue up and are caught up on resume. Also a command ("Pause embedding" / "Resume embedding") and a status-bar button. Not synced, survives restarts | off |
| Progress in status bar | Shows embedding progress; revealed automatically during a reindex and while paused | off |
| Notice when the endpoint fails | Shows a notice when the endpoint for the search does not answer or cannot be used; the embedding status under “Connection” shows it either way (`endpointNotices` in `data.json`) | on |

### Index

| Setting | Effect | Default |
|---|---|---|
| Index folder | Where the index lives inside the vault | `_vaultrag` |
| Hide index folder in file explorer | Cosmetic hiding in the file explorer; data and sync unaffected | on |

### Index robustness

| Item | Effect |
|---|---|
| Index state | Read-only summary: how many notes are indexed vs. present. When rows carry no change mark (the file date and size noted when a note is indexed), it says so: "N of M notes have no change mark — edits made outside Obsidian are not noticed there". Such a note is only re-embedded once you change it in Obsidian; a full re-index sets the marks |
| Restore from backup | Opens the snapshot picker (last three, device-local) |
| Reindex vault | Full rebuild — the last resort |

### Chat

| Setting | Effect | Default |
|---|---|---|
| Chat endpoints / model | LLM used for chat, Smart Apply and LLM reformatting; each row may add its own API key (kept in Obsidian's keychain, not in `data.json`) and model (no model-guard here — chat has no index to protect). The list is tried in order and the first reachable row is used; if none answers, chat reports “No chat endpoint is reachable” instead of trying a dead row | `http://localhost:1234` · `qwen3` |
| Context notes | How many retrieved notes are offered as context; `0` ("Off") sends none and makes no embedding request. While embedding is paused only pinned notes go along | `5` |
| Context budget | Maximum characters of context; ceiling follows the model window | `12000` |
| System prompt | Grounding instruction sent with every conversation. Leave it empty and the built-in default follows the context and the interface language: it promises answers from your notes only when notes actually go along; a prompt you wrote is never changed. *Edit shipped prompt* loads the default into the empty field (left unchanged, it still counts as the default), the copy icon copies the prompt in use, the reset icon empties the field and puts your own text into the clipboard first | see settings |
| Input position | Composer above or below the transcript | bottom |
| Enter sends | On: Enter sends, Shift+Enter newline · Off: reversed | on |

### Past chats

| Setting | Effect | Default |
|---|---|---|
| Folder | Vault folder for saved chats, one `.json` file per chat. Empty means `Vault Retrieval/Chats`. Changing it does not move chats that are already saved. Whether your sync service picks the files up depends on its settings | empty |
| Keep past chats | How many saved chats are kept, `0` to `500`. `0` turns past chats off: **New** then asks before it clears a conversation, and the history button is hidden. Above `0` the chat is saved after every answer, **New** saves and clears without asking, and saving deletes the oldest chats beyond the number | `0` |

### Links and images in answers

The chat cuts dangerous link targets out of an answer (`javascript:`, `data:`, `file:`, `app:`) whatever you set here. Two kinds of target are off by default and can be allowed:

| Setting | Effect | Default |
|---|---|---|
| Allow obsidian:// links | Answers can contain links that trigger Obsidian actions, such as opening another vault. Only turn this on if you trust the answers | off |
| Show local images from the vault | Show images from your vault in answers. Remote images always stay blocked | off |

A switch works on the next answer and when the transcript is redrawn; an answer already on screen keeps what was cut from it. A cut link still looks like a link but does nothing.

### Model requests

One collapsible section **Request** covers all three call sites: chat (*grounded*), Smart Apply (*structured*) and reformatting (*transform*). It shows what is sent per mode and whether it takes effect on your backend, takes overrides per mode × model family, and shows the last request and any deviations of the session. The values come from a shared table by model family and backend (LM Studio, Open WebUI, unknown); with an LLM Endpoint Manager the family of an alias comes from there, otherwise it is estimated from the name. A temperature or "suppress thinking" you had set in an older version was carried over into this section on the first start.

| Setting | Effect | Default |
|---|---|---|
| Overrides | Own value for one field (temperature, top_p, top_k, min_p, presence_penalty, reasoning_effort, max_tokens) in one mode and for one family | none — the table decides |
| Thinking level | One level per mode, chosen in the dropdown next to the brain icon in the model row of the chat, Smart Apply and Reformat tabs. The dropdown lists the levels of the model: off, low, medium and high, plus very high and max for models that offer them. A model that cannot switch thinking off (gpt-oss) has no *off*: the lowest level is sent | off |

### Secret masking

Chat, Smart Apply and reformat requests are masked before they are sent: tokens, `Bearer …` headers, private-key blocks and similar secrets in the text are replaced by placeholders (`[redacted-token-1]`), and the same value always gets the same placeholder. The answer is translated back, so you see and get your original text; Smart Apply's JSON result is restored with escaping, so a multi-line value stays valid JSON. The LLM Lab log records the masked text — what the server actually saw. Images are not masked.

### Reformat

| Setting | Effect | Default |
|---|---|---|
| Your own reformat functions | A list of title + instruction pairs. Each one appears in the sidebar's reformat tab and in the command's picker, next to the built-in LLM functions, and runs with a preview like them. The built-in functions (list, prose, table, Mermaid, free instruction) and the mechanical ones (transpose, table to list, callout, remove line breaks) are fixed. A row needs both fields to be offered | empty |

### Smart Apply *(opt-in)*

| Setting | Effect | Default |
|---|---|---|
| Enable Smart Apply | Adds the tab and the command | off |
| Template folder | Where templates are read from | `Templates/` |
| Model | Overrides the active chat endpoint's model for Smart Apply. If a fallback endpoint doesn't know the name, Smart Apply fails loudly | chat endpoint's model |
| Endpoint | With an LLM Endpoint Manager, the model row of the Smart Apply tab groups all models by endpoint; picking one there makes Smart Apply use that endpoint, the chat keeps its own. *Automatic* follows the chat again. If the chosen endpoint is switched off, deleted or has no key, Smart Apply sends nothing and says so. Without the manager Smart Apply uses the chat's endpoint and model | follows the chat |
| Smart Apply max tokens | Output cap for a restructuring run | `4096` |
| Copy into model profile | Copies your own “Smart Apply max tokens” into the profile of the Smart Apply model in the LLM Endpoint Manager, only where the profile leaves the answer length open. Shown with a manager that offers this, once the value differs from the default | — |
| Smart Apply default mode | Deterministic (assign only) · Additive (infer + add); a third mode, transformative, is reserved and disabled in the panel | Deterministic |

### Integrator *(opt-in)*

| Setting | Effect | Default |
|---|---|---|
| Enable Integrator | Adds the sixth tab (review inbox) and the automatic trigger; applies at the next plugin reload. Nothing is written until you accept a suggestion | off |
| Folders | Comma-separated path prefixes; notes under them get suggestions automatically after each change. Empty: commands only | empty |
| Where to write links | Section at the end of the note, or a frontmatter list property (only the lines of that one property are touched) | Section at the end |
| Section heading | Heading written into the note as-is, not translated | `Verwandte Notizen` |
| Frontmatter property | Name of the list property; a block scalar is left untouched and reported | `related` |
| Suggestions per note | Maximum number of link candidates per note (1–20) | `5` |
| Minimum similarity | Candidates below this cosine similarity are not suggested; independent of the search threshold (0–1) | `0.50` |

### MCP server *(desktop only)*

| Setting | Effect | Default |
|---|---|---|
| Enable MCP server | Starts the loopback HTTP server while Obsidian runs | off |
| Port | Listening port on `127.0.0.1`. If it is taken when you turn the server on (or press **Use next free port**), the next free port is used and saved | `8123` |
| Token | Bearer token required on every request; stored in Obsidian's keychain, not in `data.json` (device-local: another device generates its own) | generated |

## MCP tools

| Tool | Returns | Needs the embedding endpoint |
|---|---|---|
| `search` | Semantic search over the vault → `{path, score}` | yes (embeds the query) |
| `related` | Notes related to a given note | no — served from the index |
| `read_note` | Full Markdown of a note (`.md` only, excludes respected) | no |
| `note_links` | Links out of and into a note, with counts | no — works offline |
| `orphan_notes` | Notes without any link, optionally in a folder | no — works offline |
| `central_notes` | The most connected notes of a topic or folder | only with a `query` |

Read access is limited to real vault Markdown files; deleted notes (`.trash/`) and paths outside the vault are refused. The server never writes.

## Plugin API

Exposed as `app.plugins.plugins["vault-retrieval"].api` for other Obsidian plugins. Read-only, no consent gate, no registration — a plugin that can call this already runs with full vault access.

| Member | Signature |
|---|---|
| `apiVersion` | `1` |
| `status()` | `{ apiVersion: number, indexed: boolean, noteCount: number }` — synchronous, no network |
| `search(query, opts?)` | `Promise<Result>` — needs the embedding endpoint |
| `related(path, opts?)` | `Promise<Result>` — served from the index, offline |

`opts` is `{ k?: number, minSim?: number }`; both fall back to your settings. Exclude prefixes always come from settings and cannot be overridden by the caller.

`Result` is `{ ok: true, hits: { path: string, score: number }[] }` or `{ ok: false, reason }`, where `reason` is `"no-index"`, `"offline"`, or `"not-indexed"` (plus the offending `path`). Calls never throw, return only JSON-serialisable values, and never carry translated text — `reason` is a code for the caller to phrase.

Note reading and raw embedding vectors are deliberately absent: consumers read the vault through Obsidian, and vectors would couple them to the index dimension, model and quantisation.

## Index format

`<vault>/<index folder>/` holds a single container file, `index.bin`:

| Segment | Contents |
|---|---|
| Magic | `"VRIX"` |
| `headerLen` | `u32`, little-endian |
| Header | JSON manifest — model, dimensions, count, note paths, `schema_version: 2` |
| Matrix | Int8, one row per note, `count × 256` bytes |
| CRC32 | Checksum over everything before it |

Fixed properties: **256** dimensions (Matryoshka-truncated), int8 quantisation with scale **127**, one vector per note aggregated as the **mean** of its chunk vectors.

One file rather than three, and that is the whole point: file sync services resolve conflicts **per file** and know nothing about groups, so a three-file index could end up as a mixture of two generations that no device ever wrote. A container can only ever arrive whole or broken, and a broken one is caught by the CRC on load — a mismatch is treated as damage, the plugin refuses to write and says so rather than overwriting good data, and it will try to heal itself from a device-local backup. See [Explanation → Why the index defends itself](../explanation/index.md#why-the-index-defends-itself).

Indexes written before 0.18.0 (`notes.i8` + `paths.json` + `manifest.json`) are migrated into the container on first load, byte for byte — no re-embedding, no quality loss.

The queue of notes awaiting re-embedding is not part of the index. Each device keeps its own, `pending-<device>.json` in the plugin folder, and losing it costs nothing: the check at the next start finds the same notes. Before 0.61.2 it was one `pending.json` next to the index, shared by all devices. It is read once after the update and then left alone; you can delete it when no device runs an older version any more.

## Files and locations

| Path | What it is | Synced |
|---|---|---|
| `<vault>/_vaultrag/` | The index (configurable location) | yes, if your sync includes non-Markdown files |
| `<plugin folder>/pending-<device>.json` | Notes queued for re-embedding, one file per device | no with Obsidian Sync; harmless where the whole plugin folder is synced |
| `<plugin folder>/index-backups/` | Index snapshots (grandfather-father-son, at most 23) | no — device-local by design |
| `<plugin folder>/data.json` | Your settings | depends on your sync configuration |

**Chat** and **embedding** endpoint API keys live in Obsidian's keychain (**Settings → Keychain**), not in `data.json`; they do not travel with settings sync, so enter them again on each device. A key belongs to the server it was entered for: if the address of an entry changes to another host or port, or from `https` to `http`, the key is sent there only after you choose “Use it here too” on the row or enter a new one. Keys found in `data.json` from older versions are moved to the keychain when the plugin loads. With model profiles in the LLM Endpoint Manager, a thinking level picked for a model whose profile sets one is stored per model (`request.thinkingByModel`). After “Start over with default settings”, or when the list of excluded paths cannot be read, `excludeUnconfirmed` is set and nothing is embedded until you confirm “Resume embedding”. See [`SECURITY.md`](https://github.com/johannes-kaindl/vault-rag/blob/main/SECURITY.md).

## Architecture

Module layout, invariants and contributor conventions live in [`AGENTS.md`](https://github.com/johannes-kaindl/vault-rag/blob/main/AGENTS.md).

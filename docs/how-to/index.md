---
plugin: vault-retrieval
bereich: how-to
summary: "Chat needs a second endpoint: a local LLM that generates text (embeddings alone can't answer questions)."
---

# How-to guides

> **Diátaxis: How-to.** Task-oriented: how to accomplish a specific thing. Assumes you have a working index — if not, start with the [Tutorial](../tutorial.md).

> **Interface language:** the UI follows Obsidian's language setting — English by default, German when Obsidian is set to German. Exact strings are given in `code`, in English.

- [Set up grounded chat](#set-up-grounded-chat)
- [Reformat a selection](#reformat-a-selection)
- [Restructure a note into a template (Smart Apply)](#restructure-a-note-into-a-template-smart-apply)
- [Repair an index that lost notes](#repair-an-index-that-lost-notes)
- [Restore an index backup](#restore-an-index-backup)
- [Move the index folder](#move-the-index-folder)
- [Use your vault from Claude Code and other MCP clients](#use-your-vault-from-an-mcp-client)
- [Sync the index across devices](#sync-the-index-across-devices)

## Set up grounded chat

Chat needs a second endpoint: a local LLM that generates text (embeddings alone can't answer questions). [LM Studio](https://lmstudio.ai) is a common choice.

1. Start your LLM server and note its address (LM Studio defaults to `http://localhost:1234`).
2. In **Settings → Vault Retrieval**, set the chat endpoint and pick a model — the dropdown populates from the server. The same model row sits below the conversation, next to the input, in the chat tab (in the Smart Apply tab and at the top of the Reformat tab as well): it switches the model, offers *Automatic*, reloads the list and carries the thinking level; it is locked while an answer is being written. Hover the model name to see it in full. When the window is low (under 640 px, for example with the keyboard open on a phone), the row moves next to the history button below the input to leave room for the answer. In the Reformat tab the row is labelled *Reformat (chat model)* because the rewrites go through the chat connection: a model chosen there is the chat's model too.
3. Open the sidebar (**layers** ribbon icon) and switch to the chat tab.

Ask a question. The plugin retrieves the most relevant notes, feeds them as context, and streams the answer. The context panel above the conversation shows exactly which notes were used; you can remove one and re-ask to see the difference.

**Enter behaviour** is configurable: by default Enter sends and Shift+Enter inserts a newline.

**Thinking models:** if the model emits reasoning, it appears in a collapsible block above the answer and is never fed back into the conversation. The dropdown next to the brain icon in the model row sets the thinking level for that tab (*off* up to the highest level of the model); if the model thinks although it was switched off, the **Request** section lists it under "deviations" and a notice tells you once per session.

## Keep and reopen past chats

Past chats are off by default. To turn them on, set **Settings → Vault Retrieval → Past chats → Keep past chats** above `0`.

1. Ask your questions as usual. After every answer the conversation is saved as a `.json` file in the folder you chose (default `Vault Retrieval/Chats`).
2. **New** (the pencil icon at the top right of the chat, or the command `Start new chat`) now saves the conversation and clears the window without asking.
3. The history button below the input (or the command `Open past chats…`) lists your saved chats. Open one to continue it; the one you were in is saved first. The dialog also deletes a chat for good.

With *Keep past chats* at `0`, **New** asks before it clears a conversation, because nothing was saved. Saving a chat deletes the oldest ones beyond the number you keep.

## Reformat a selection

Select a block of text, then run `Reformat section` from the command palette or the editor's right-click menu. Alternatively use the reformat tab in the sidebar, which shows what is currently selected.

Two kinds of transform:

- **Mechanical** (transpose a table, table → list, wrap in a callout) — computed locally, applied instantly, no LLM involved. Undo with Cmd/Ctrl+Z.
- **LLM-backed** (→ list, → prose, → table, → Mermaid, or a free-text instruction) — streamed into a preview window. Nothing is replaced until you click **Apply**; you can regenerate first. The finished preview shows exactly the text that will be written, and **Copy** takes the same text to the clipboard.
- **Your own functions** — under **Settings → Vault Retrieval → Reformat** add a title and an instruction; the function appears next to the built-in LLM ones and works the same way.

Text from the model stays text in your note. Tables, callouts, diagrams and ordinary code blocks are written as the model gave them. In some places there is an invisible character (U+2060) in the note and in the copied text. If you want another plugin to run a code block from the answer, type its first line again; otherwise it stays text.

Reformatting requires editing mode. In reading mode Obsidian exposes no editor state, so the buttons stay disabled and tell you why. If you edit the note while a preview is open, the replacement is refused rather than applied at a position that has moved.

## Restructure a note into a template (Smart Apply)

Smart Apply is off by default. Enable it under **Settings → Vault Retrieval → Smart Apply**; it then appears as an extra sidebar tab and adds the command `Open Smart Apply`.

1. Put your templates in the configured template folder.
2. Open a messy note and the Smart Apply tab. The template list is ranked by relevance to the current note (cosine over the same index — no re-embedding) and updates as you switch notes.
3. Pick a template and generate. A diff gate shows what moves where.
4. Accept, regenerate, or pick a different template.

The body is rebuilt from **your** bytes — the model decides where blocks go, not what they say. Templates can describe themselves to the model through `%%` comments, which are stripped from the result.

The properties of the note stay, also nested and multi-line ones, lists of objects and comments. The list of fields shows what will be written: a field counts as unchanged only if its lines stay the same. If a property could not stay as it is, Smart Apply writes nothing, names it and says what to change in the note; see [Troubleshooting](../troubleshooting.md#smart-apply-is-missing-or-fails).

In the mode *Additive*, every value and every addition the model suggests has its confidence and a checkbox next to it. Clear the checkbox to leave that one out.

### Tell the model what a template means

A template can carry two more hints. Both are optional.

- **A comment behind a frontmatter key** explains what belongs in that property. The model gets it as a hint; the comment itself is not part of the value. The `#` needs a space before it (or sits where the value would start), and it works for top-level keys only. A value that itself contains ` #` has to be quoted.
- **`smartapply_modus`** sets the mode the panel preselects when you switch to a note and this template is the preselected one: `deterministisch` (assign only) or `additiv` (assign and infer). The English names `deterministic` and `additive` work too. Without the key, or with an unknown value, **Smart Apply default mode** in the settings decides. The key is not copied into your note.

```markdown
---
type: meeting
date: # day the meeting took place, as YYYY-MM-DD
attendees: [] # first names only
smartapply_modus: additiv
---

## Decisions
%% one bullet per decision, name who owns it %%
```

### Let the model annotate a template

Instead of writing the hints by hand, run `Annotate template` with the template open (it must lie in the template folder, and Smart Apply must be enabled).

1. A preview shows the template with a `%%` hint under each heading and a `# comment` behind each property that has none yet. Nothing is written yet.
2. **Apply** writes it. Your template text stays unchanged; only the hints are added.
3. The notice afterwards has an **Undo** button that restores the previous file.

The template text goes to your chat endpoint for this. If a heading already has a `%%` hint or a property already has a comment, it is left alone.

### Derive a template from existing notes

Open a note with a `type` property and run `Derive template from notes`. The plugin collects the headings and properties of all notes with the same `type` (at least 3; the template folder, folder notes and excluded paths are not read), shows the resulting template in a preview and, on **Apply**, creates it in the template folder. It never overwrites a file; if the name is taken, it adds a number. No model is involved.

## Pause embedding (free the embedding model)

A loaded embedding model can hold gigabytes of memory — noticeable when you render images or run another large model next to Obsidian.

1. Run the command **Pause embedding**, switch on **Embedding paused** in the settings, or click the status-bar item while it shows ⏸.
2. While paused, nothing is sent to the embedding endpoint: the search tab says so (with a **Resume** button), the chat adds only the notes you pinned, and Smart Apply, MCP and the plugin API answer "paused". Related notes keep working — they read straight from the index.
3. Notes you change meanwhile queue up. **Resume embedding** catches them up right away. Deleting and renaming still update the index during the pause, and an index that arrives from another device is still merged.

The pause applies to this device and every vault on it, survives restarts, and is not synced. A reindex that is running waits at its next batch boundary and carries on afterwards.

## Repair an index that lost notes

If the index is missing notes — after a partial sync, an interrupted run, or a device that was offline for a while — run `Complete index (missing notes)`.

This is a **delta** operation: it compares the vault against the index and embeds only what is absent. It does not touch existing vectors, and it is much faster than a full reindex. Empty notes are skipped rather than counted as failures, and the result message says plainly how many were added, skipped and failed.

The plugin also checks by itself, each time Obsidian starts on a desktop, whether notes were added or changed while it was closed. A few are embedded in the background. If there are many (more than 20 and more than 5 % of your notes), it asks first, because embedding them can take a while. **Later** asks again at the next start, and the command **Complete index (missing notes)** embeds the same notes at any time. Finished work is saved every 200 notes.

A note counts as changed when its modification time or size differs from the one recorded in the index. A freshly cloned Git vault therefore shows every note as changed, because Git does not keep modification times.

## Restore an index backup

Run `Index aus Backup wiederherstellen` and pick a snapshot. The plugin keeps device-local copies (in the plugin folder, so they are **not** synced) and takes one after every successful load, after catching up on more than 20 notes, and before risky operations. Recent copies are kept densely, older ones thinned out: the six newest of today, the oldest of each of the last seven days, of the last four weeks and of the last six months — at most 23, and the newest copy is never removed.

> **Caveat worth knowing:** backups are taken from what is currently on disk. If a problem went unnoticed for a while, the newer snapshots may already contain it. For a bad index the honest fallback is a full reindex or a filesystem-level backup (Time Machine, Borg, …).

## Move the index folder

Change the index folder in settings. The plugin **copies** the index to the new location, checks that the copy is complete, and only then removes the old folder — and only if that folder contains nothing but index files. If the copy is incomplete, nothing is deleted.

Note that `_vaultrag` is deliberately not a dot-folder: Obsidian Sync ignores dot-folders, and the index is meant to travel with the vault.

## Use your vault from an MCP client

The plugin can expose its index to MCP clients (Claude Code, and others) through an in-plugin HTTP server. Desktop only — the toggle is disabled on mobile.

1. Enable the MCP server in settings. A token is generated for you. If another vault already uses the port, the next free one is taken and the snippet carries it.
2. Use the "copy command" button to get a ready-made registration command:

```bash
claude mcp add --transport http vault-retrieval http://127.0.0.1:8123/mcp \
  --header "Authorization: Bearer <token>"
```

Six read-only tools are exposed: `search`, `related`, `read_note`, `note_links`, `orphan_notes` and `central_notes`. The server binds to `127.0.0.1`, requires the bearer token on every request, runs only while Obsidian is open, and never writes to your vault. Excluded folders are respected, and only real vault Markdown files can be read.

## Sync the index across devices

The index is a normal folder in your vault, so any sync mechanism carries it. With **Obsidian Sync**, enable **"Sync all other file types"** — otherwise `_vaultrag/` is skipped and your other devices have no index.

On a device that receives the index by sync, related notes work immediately and offline. Semantic search (and chat) need a reachable endpoint there, because each query is embedded first; so does *updating* the index.

You can keep Obsidian open on several devices. When another device's index arrives, the plugin loads it and merges it with its own before it writes anything, note by note: for each note the row made from the newer version stays, and nothing you deleted or excluded on this device comes back. If the other index arrived while Obsidian was closed, a desktop takes missing rows from its own backups at the next start. Phones and tablets keep merged rows in memory and leave writing them to a desktop. Two devices that see the same new note at the same time still both embed it. Indexes made with different embedding models are never mixed.

If the index arrives before the notes it describes, its rows wait up to a day for them. A desktop that does not sync a folder removes that folder's rows after a day; a device that has the notes puts them back, and the first one repeats this only at growing intervals.

Each device keeps its own list of notes waiting to be embedded, in the plugin folder. A note leaves the list as soon as another device has embedded it.

The index folder cannot be moved while notes are being embedded. Wait until the run is finished, or stop it first.

The index is a single container file (`index.bin`), so a sync service cannot deliver a mixed generation. While saving, short-lived `.tmp` and `.prev` files can appear next to it and may be synced as well; they are harmless, because a reader takes `index.bin` first and the next save cleans them up. See [Explanation → Why the index defends itself](../explanation/index.md#why-the-index-defends-itself).

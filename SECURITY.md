# Security Policy

## Supported versions

The most recently released version receives security fixes.

## Reporting a vulnerability

Please do **not** report security issues as public issues. Instead, email **code@jkaindl.de** (PGP-encrypted if you like). You'll get a prompt acknowledgement and updates on the fix.

## Scope notes

Related notes are computed on your device from the synced index and send nothing. Semantic search also ranks on your device, but sends each query to the embedding endpoint to be embedded. Chat and embedding talk to whatever **endpoint you configure** — by default one under your control, local or on your own network. Choose an endpoint of a third-party provider, and the relevant request content (search queries, chat context, note text) goes to that provider instead; the plugin sends nothing anywhere else.

Claude endpoints (Anthropic Messages API, through the LLM Endpoint Manager) are only used when you pick one yourself; "Automatic" never does. The MCP server and the tools offered to other plugins only read; excluded folders and Obsidian's excluded files are left out of their results.

**Chat** and **embedding** endpoint API keys are stored in Obsidian's keychain (`app.secretStorage`), not in `data.json`, and do not travel with settings sync. An endpoint key belongs to the server it was entered for: if the address of an entry changes to another host or port, or from `https` to `http`, also through sync, the key is not sent there until you allow it. A request with a key accepts `http` and `https` addresses only, and error messages do not repeat a user name or password that is part of an address. Keys found in `data.json` from older versions are moved there when the plugin loads. Secrets found in the text of a chat, Smart Apply or reformat request (tokens, bearer headers, private-key blocks) are replaced by placeholders before the request is sent and restored in the answer. Treat the URLs and any credentials you put in the settings as trusted local configuration — anyone with access to your vault folder or your synced settings can read them.

/**
 * Attrappen-Endpunkt für den Trockenlauf: ein lokaler HTTP-Server ohne Modell, der deterministisch antwortet.
 *
 *  - `/v1/embeddings`: ein Vektor der verlangten Länge (Vorgabe 4096, wie qwen3-embedding:8b) aus einem Wortbeutel: jedes Wort ab zwei
 *    Zeichen fällt per FNV-1a-Hash auf eine der ersten 256 Stellen (Vorzeichen aus einem weiteren Bit), der Rest bleibt null. Die ersten
 *    256 Stellen sind die, die der Index nach dem Kürzen behält (Matryoshka); Texte mit gemeinsamen Wörtern liegen so nah beieinander.
 *  - Modus `verdreht`: derselbe Vektor mit verkehrtem Vorzeichen; das ist die „absichtlich falsche Antwort“ der Gegenprobe. Der Index
 *    bleibt aus dem richtigen Modus gebaut, die erwartete Notiz rückt damit ans Ende der Rangfolge, deterministisch (ein anderer
 *    Hash-Samen ergäbe Zufallsvektoren, die bei wenigen Notizen mit Wahrscheinlichkeit 1/n doch auf Rang 1 treffen).
 *  - `/v1/chat/completions`: ein Fragenvorschlag als JSON aus den ersten Inhaltswörtern des mitgeschickten Textes (nach `TEXT:`).
 *  - `/v1/models`: das eine Modell.
 *
 * Dazu baut {@link baueFixtureIndex} einen Index im echten Containerformat aus einem Ordner erfundener Notizen, über dieselbe Kette wie
 * das Plugin (Frontmatter ab, `chunkMarkdown`, Einbetten, `toIndexVector`, int8, `encodeContainer`).
 */
import { createServer, type Server } from "node:http";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { chunkMarkdown } from "../../src/vendor/kit/chunker";
import { toIndexVector } from "../../src/vendor/kit/embed-vector";
import { CONTAINER_FILE, encodeContainer } from "../../src/vendor/kit/index-container";
import { quantizeInt8, type IndexManifest } from "../../src/vendor/kit/vector-index";

export const ATTRAPPE_MODELL = "attrappe-hash";
export const SICHTBARE_DIM = 256;

function fnv(s: string, samen: number): number {
  let h = (0x811c9dc5 ^ samen) >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** Der Attrappen-Vektor eines Textes (nicht normiert, wie ein Server, der rohe Vektoren liefert). */
export function hashEmbedding(text: string, dim = 4096, vorzeichen: 1 | -1 = 1): Float32Array {
  const v = new Float32Array(dim);
  for (const w of text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []) {
    const h = fnv(w, 0);
    v[h % Math.min(SICHTBARE_DIM, dim)] += ((h & 0x80000000) !== 0 ? -1 : 1) * vorzeichen;
  }
  return v;
}

export type AttrappenModus = "richtig" | "verdreht";

export interface Attrappe {
  url: string;
  anfragen: { embeddings: number; chat: number };
  /** alle Texte, die als Embedding-Eingabe ankamen (für den Beleg, dass ein Präfix den Endpunkt erreicht) */
  eingaben: string[];
  schliesse(): Promise<void>;
}

/** Startet die Attrappe auf 127.0.0.1 (`port` 0: frei gewählt). */
export function starteAttrappe(opts: { port?: number; dim?: number; modus?: AttrappenModus } = {}): Promise<Attrappe> {
  const dim = opts.dim ?? 4096;
  const vorzeichen = opts.modus === "verdreht" ? -1 : 1;
  const anfragen = { embeddings: 0, chat: 0 };
  const eingaben: string[] = [];
  const server: Server = createServer((req, res) => {
    const antworte = (status: number, body: unknown): void => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    let roh = "";
    req.on("data", (c: Buffer) => { roh += c.toString("utf8"); });
    req.on("end", () => {
      if (req.method === "GET" && req.url === "/v1/models") { antworte(200, { data: [{ id: ATTRAPPE_MODELL }] }); return; }
      let body: Record<string, unknown>;
      try { body = JSON.parse(roh) as Record<string, unknown>; } catch { antworte(400, { error: "kein JSON" }); return; }
      if (typeof body.model !== "string" || body.model === "") { antworte(400, { error: "model fehlt" }); return; }
      if (req.method === "POST" && req.url === "/v1/embeddings") {
        const input = Array.isArray(body.input) ? body.input : [body.input];
        if (!input.every((x) => typeof x === "string")) { antworte(400, { error: "input muss Text sein" }); return; }
        anfragen.embeddings++;
        eingaben.push(...(input as string[]));
        antworte(200, { data: (input as string[]).map((t, i) => ({ index: i, embedding: Array.from(hashEmbedding(t, dim, vorzeichen)) })) });
        return;
      }
      if (req.method === "POST" && req.url === "/v1/chat/completions") {
        anfragen.chat++;
        const msgs = Array.isArray(body.messages) ? (body.messages as { content?: unknown }[]) : [];
        const nutzer = String(msgs[msgs.length - 1]?.content ?? "");
        const text = nutzer.split("TEXT:")[1] ?? "";
        const woerter = [...new Set((text.toLowerCase().match(/[\p{L}]{5,}/gu) ?? []))].slice(0, 4);
        const vorschlag = { suche: woerter.slice(0, 3).join(" "), chat: `Was steht in meinen Notizen über ${woerter.slice(0, 2).join(" und ")}?` };
        antworte(200, { choices: [{ message: { role: "assistant", content: "```json\n" + JSON.stringify(vorschlag) + "\n```" } }] });
        return;
      }
      antworte(404, { error: `unbekannt: ${req.method ?? ""} ${req.url ?? ""}` });
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port ?? 0, "127.0.0.1", () => {
      const a = server.address();
      const port = typeof a === "object" && a ? a.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}`,
        anfragen,
        eingaben,
        schliesse: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

/** Alle `.md` unter `ordner` (rekursiv, ohne Punkt-Ordner), vault-relativ mit `/`. */
export function markdownDateien(ordner: string): string[] {
  const aus: string[] = [];
  const geh = (d: string): void => {
    for (const n of readdirSync(d)) {
      if (n.startsWith(".") || n === "node_modules") continue;
      const p = join(d, n);
      if (statSync(p).isDirectory()) geh(p);
      else if (n.toLowerCase().endsWith(".md")) aus.push(relative(ordner, p).split("\\").join("/"));
    }
  };
  geh(ordner);
  return aus.sort();
}

/** Baut `<ziel>/index.bin` aus den Notizen in `vault` mit der Attrappen-Einbettung; Rückgabe: die Pfade im Index. */
export function baueFixtureIndex(vault: string, ziel: string, opts: { dim?: number; ausschliessen?: string[] } = {}): string[] {
  const indexDim = SICHTBARE_DIM;
  const pfade: string[] = [];
  const zeilen: Int8Array[] = [];
  for (const p of markdownDateien(vault)) {
    if ((opts.ausschliessen ?? []).some((a) => p.startsWith(a))) continue;
    const chunks = chunkMarkdown(readFileSync(join(vault, p), "utf8"));
    if (chunks.length === 0) continue;
    const vecs = chunks.map((c) => hashEmbedding(c.text, opts.dim ?? 4096));
    pfade.push(p);
    zeilen.push(quantizeInt8(toIndexVector(vecs, indexDim)));
  }
  const matrix = new Uint8Array(pfade.length * indexDim);
  zeilen.forEach((z, i) => matrix.set(new Uint8Array(z.buffer, z.byteOffset, z.byteLength), i * indexDim));
  const manifest: IndexManifest & Record<string, unknown> = {
    schema_version: 2, embedding_model: ATTRAPPE_MODELL, source_dim: opts.dim ?? 4096, index_dim: indexDim, granularity: "note",
    aggregation: "mean", quant: "int8", scale: 127, count: pfade.length,
  };
  mkdirSync(ziel, { recursive: true });
  writeFileSync(join(ziel, CONTAINER_FILE), new Uint8Array(encodeContainer(manifest, pfade, matrix)));
  return pfade;
}

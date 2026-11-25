/**
 * Lädt eine KOPIE des vault-rag-Index lesend, über denselben Weg wie das Plugin (code-kit `loadContainerIndex`: Container dekodieren,
 * CRC prüfen, int8 entpacken, Zeilen normieren). Das Skript schreibt nie in den Index: der Speicheradapter kennt nur Lesen, jede
 * schreibende Methode wirft. Den Live-Index eines Vaults (`<vault>/_vaultrag/` neben `<vault>/.obsidian/`) lehnt es ab: ein anderer
 * Prozess (das Plugin, eine Embedding-Session) kann ihn gerade umschreiben, und eine Messung braucht einen festen Stand.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { loadContainerIndex } from "../../src/vendor/kit/index-store";
import { CONTAINER_FILE } from "../../src/vendor/kit/index-container";
import { VectorIndex, type IndexStorage } from "../../src/vendor/kit/vector-index";

export interface GeladenerIndex {
  index: VectorIndex;
  /** Ordner der Kopie (absolut) */
  ordner: string;
  dateiBytes: number;
  matrixBytes: number;
  /** Arbeitsgedächtnis der entpackten Matrix (float32) */
  ramBytes: number;
}

/** Der Ordner, in dem `index.bin` liegt: ein Pfad auf die Datei oder auf ihren Ordner. */
export function indexOrdner(pfad: string): string {
  const abs = resolve(pfad);
  return basename(abs) === CONTAINER_FILE ? dirname(abs) : abs;
}

/** Wirft, wenn `ordner` der Index-Ordner eines Vaults ist (der Elternordner trägt `.obsidian/`). */
export function verweigereOriginal(ordner: string): void {
  if (existsSync(join(dirname(ordner), ".obsidian"))) {
    throw new Error(`Das ist der Live-Index eines Vaults (${ordner}; daneben liegt .obsidian/). Bitte eine Kopie angeben: cp -R <vault>/_vaultrag <ziel> — der Messlauf liest nur Kopien.`);
  }
}

const NUR_LESEN = (was: string): never => { throw new Error(`Messrahmen: ${was} ist gesperrt, der Index wird nur gelesen.`); };

/** Speicheradapter, der nur liest. */
export const NUR_LESEN_SPEICHER: IndexStorage = {
  exists: (p) => Promise.resolve(existsSync(p)),
  readBinary: (p) => {
    const b = readFileSync(p);
    return Promise.resolve(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  },
  writeBinary: () => NUR_LESEN("writeBinary"),
  mkdir: () => NUR_LESEN("mkdir"),
  remove: () => NUR_LESEN("remove"),
};

export async function ladeIndexKopie(pfad: string): Promise<GeladenerIndex> {
  const ordner = indexOrdner(pfad);
  verweigereOriginal(ordner);
  const r = await loadContainerIndex(NUR_LESEN_SPEICHER, ordner);
  if (r.state === "no-index") throw new Error(`Kein ${CONTAINER_FILE} in ${ordner}`);
  if (r.state === "corrupt") throw new Error(`${CONTAINER_FILE} in ${ordner} ist beschädigt (Container oder CRC)`);
  const dateiBytes = statSync(join(ordner, CONTAINER_FILE)).size;
  const matrixBytes = r.index.count * r.index.dim;
  return { index: r.index, ordner, dateiBytes, matrixBytes, ramBytes: matrixBytes * 4 };
}

/** Ein Index ohne die Zeilen, deren Notiz im Vault `vault` nicht (mehr) liegt: nur im Speicher, für die Messung. Tote Zeilen (umbenannte
 *  oder gelöschte Notizen, die der Index noch trägt) stehen im Plugin in jeder Trefferliste und belegen Rangplätze; mit diesem Schalter
 *  misst der Lauf die Rangfolge, die ein sauber gefegter Index hätte. */
export function ohneToteZeilen(index: VectorIndex, vault: string): { index: VectorIndex; entfernt: number } {
  const behalten: number[] = [];
  index.paths.forEach((p, i) => { if (existsSync(join(vault, p))) behalten.push(i); });
  const dim = index.dim;
  const vecs = new Float32Array(behalten.length * dim);
  behalten.forEach((r, j) => vecs.set(index.vectors.subarray(r * dim, (r + 1) * dim), j * dim));
  const paths = behalten.map((r) => index.paths[r] ?? "");
  return { index: new VectorIndex({ ...index.manifest, count: paths.length }, paths, vecs), entfernt: index.count - paths.length };
}

/**
 * Wikilink-Paare als zweite Messlatte für „verwandt“ (Johannes, Welle 38): verlinkt Notiz A auf Notiz B, soll B unter den 10 nächsten
 * Nachbarn von A stehen.
 *
 * Links liest `extractLinks` des Plugins (`src/protect_markup.ts`: Links in Code, Frontmatter und Kommentaren zählen nicht, der Alias
 * nach `|` gehört nicht zum Ziel); Einbettungen (`![[…]]`) zählen nicht, sie sind Einschluss, kein Verweis. Aufgelöst wird mit code-kit
 * `createLinkResolver` gegen ALLE Notizen des Vaults (wie Obsidian: relativ, vom Vault-Wurzel, eindeutiger Dateiname) und erst danach auf
 * den Index beschränkt; ein Name, der im Vault zweimal vorkommt, bleibt mehrdeutig, auch wenn nur eine der beiden Notizen im Index steht.
 * Nur Paare, in denen A und B im Index stehen und keine von beiden unter einem Ausschluss liegt. Je Ziel B höchstens `jeZiel` Paare,
 * damit eine Übersicht, auf die hundert Notizen zeigen, die Stichprobe nicht füllt. Die Stichprobe ordnet `probeOrder` (code-kit
 * `probe-core`, Hash je Paar statt Position: eine neue Notiz verschiebt nicht die ganze Auswahl).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { extractLinks } from "../../src/vendor/kit-app/vault-retrieval/core/protect_markup";
import { createLinkResolver } from "../../src/vendor/kit/link-resolver";
import { probeOrder } from "../../src/vendor/kit/probe-core";
import { markdownDateien } from "./attrappe-lib";
import type { Paar } from "./messlauf-lib";

export interface PaareZaehlung {
  notizenImVault: number;
  gelesen: number;
  links: number;
  aufgeloest: number;
  paareGesamt: number;
  stichprobe: number;
}

export function zieheWikilinkPaare(opts: {
  vault: string;
  indexPfade: readonly string[];
  ausschliessen: readonly string[];
  n: number;
  seed: number;
  jeZiel?: number;
}): { paare: Paar[]; zaehlung: PaareZaehlung } {
  const alle = markdownDateien(opts.vault);
  const resolve = createLinkResolver(alle.map((path) => ({ path })));
  const imIndex = new Set(opts.indexPfade);
  const aus = (p: string): boolean => opts.ausschliessen.some((e) => e !== "" && p.toLowerCase().startsWith(e.toLowerCase()));
  const z: PaareZaehlung = { notizenImVault: alle.length, gelesen: 0, links: 0, aufgeloest: 0, paareGesamt: 0, stichprobe: 0 };
  const gesehen = new Set<string>();
  const kandidaten: { path: string; a: string; b: string }[] = [];
  for (const a of alle) {
    if (!imIndex.has(a) || aus(a)) continue;
    let text: string;
    try { text = readFileSync(join(opts.vault, a), "utf8"); } catch { continue; }
    z.gelesen++;
    for (const ziel of extractLinks(text)) {
      if (ziel.startsWith("!")) continue;
      z.links++;
      const i = resolve(ziel, a);
      if (i === null) continue;
      z.aufgeloest++;
      const b = alle[i];
      if (b === undefined || b === a || !imIndex.has(b) || aus(b)) continue;
      const key = `${a}\u0000${b}`;
      if (gesehen.has(key)) continue;
      gesehen.add(key);
      kandidaten.push({ path: key, a, b });
    }
  }
  z.paareGesamt = kandidaten.length;
  const jeZiel = opts.jeZiel ?? 3;
  const proZiel = new Map<string, number>();
  const paare: Paar[] = [];
  for (const k of probeOrder(kandidaten, opts.seed)) {
    if (paare.length >= opts.n) break;
    const c = proZiel.get(k.b) ?? 0;
    if (c >= jeZiel) continue;
    proZiel.set(k.b, c + 1);
    paare.push({ a: k.a, b: k.b });
  }
  z.stichprobe = paare.length;
  return { paare, zaehlung: z };
}

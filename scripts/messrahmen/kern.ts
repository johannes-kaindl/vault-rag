/**
 * Messrahmen Suche, Chat-Kontext und verwandte Notizen (Welle 38): der reine Kern, ohne Datei, Netz und Obsidian.
 *
 * Hier stehen die Teile, die ein Test ohne Endpunkt prüfen kann: das Format der Fragenliste (die Streichliste im Cockpit), die Maße
 * (Recall@k, MRR), der Prüfer je Ergebnis (bestanden oder nicht, mit Grund), die Tabelle, die Prüfung einer Adresse auf ein privates Netz
 * und der Anfrage-Präfix des ersten Varianten-Arms. Die Rangfolge selbst rechnet NICHT dieser Kern: sie kommt aus der Fassade des Plugins
 * (`src/retrieval_facade.ts`) und dem Kontext-Panel (`src/context_panel.ts`), damit der Messrahmen dieselbe Auswahl misst wie das Plugin.
 *
 * Die Funktionen sind nur für die Skripte und Tests dieses Ordners exportiert; kein Plugin-Code braucht sie (kein Kit-Fall, Brief Welle 38).
 */

// ── Fragenliste ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Eine Frage des Fragensets: ein Suchtext für die Suche, ein Satz für den Chat (eines von beiden darf fehlen), dazu die Notizen, die
 *  sie beantworten (vault-relative Pfade, wie sie im Index stehen). `art` ist frei: die Vorschläge tragen „eigene Worte“, „wörtlicher
 *  Kern“, „Englisch“ und „Abschnitt“. */
export interface Frage {
  id: string;
  art: string;
  suche?: string;
  chat?: string;
  erwartet: string[];
  /** false: gestrichen (Kästchen leer). Gestrichene Fragen zählen nicht. */
  aktiv: boolean;
}

export const FRAGE_ARTEN = ["eigene Worte", "wörtlicher Kern", "Englisch", "Abschnitt"] as const;

const KOPF_ZEILE = /^- \[([ xX])\] \*\*([A-Za-z0-9_-]+)\*\* · (.+?) · (.+)$/;
const KIND_ZEILE = /^\s+- (suche|chat): (.*)$/;
const PFAD_IN_BACKTICKS = /`([^`]+)`/g;

/** Liest eine Streichliste. Eine Frage ist ein Listenpunkt `- [x] **F01** · <Art> · \`Pfad.md\`` (mehrere erwartete Notizen durch Komma
 *  getrennt, je in Backticks), darunter eingerückt `- suche: …` und `- chat: …`. Ein leeres Kästchen heißt gestrichen. Pfade stehen in
 *  Backticks, nicht als Wikilink: die Liste liegt selbst im Vault, und ein Wikilink würde den Link-Graphen ändern, den die zweite
 *  Messlatte liest. Zeilen, die nicht passen, ignoriert der Leser; doppelte IDs sind ein Fehler (eine Frage würde sonst still ersetzt). */
export function leseFragenliste(md: string): Frage[] {
  const fragen: Frage[] = [];
  const ids = new Set<string>();
  let aktuell: Frage | null = null;
  for (const zeile of md.split(/\r?\n/)) {
    const kopf = KOPF_ZEILE.exec(zeile);
    if (kopf) {
      const id = kopf[2] ?? "";
      if (ids.has(id)) throw new Error(`Fragenliste: ID ${id} doppelt`);
      ids.add(id);
      const erwartet = [...(kopf[4] ?? "").matchAll(PFAD_IN_BACKTICKS)].map((m) => (m[1] ?? "").trim()).filter((p) => p !== "");
      aktuell = { id, art: (kopf[3] ?? "").trim(), erwartet, aktiv: (kopf[1] ?? " ") !== " " };
      fragen.push(aktuell);
      continue;
    }
    const kind = KIND_ZEILE.exec(zeile);
    if (kind && aktuell) {
      const text = (kind[2] ?? "").trim();
      if (text !== "") aktuell[kind[1] === "suche" ? "suche" : "chat"] = text;
      continue;
    }
    if (zeile.trim() !== "" && !/^\s/.test(zeile)) aktuell = null;   // ein neuer Absatz beendet die Frage
  }
  return fragen;
}

/** Schreibt Fragen im Format, das {@link leseFragenliste} liest (Gegenstück für die Vorschläge). Ein Zeilenumbruch in einem Text wird
 *  zum Leerzeichen: jeder Listenpunkt steht auf einer Zeile (CORE-META-25). */
export function schreibeFragen(fragen: readonly Frage[]): string {
  const eine = (s: string): string => s.replace(/\s*\n\s*/g, " ").trim();
  return fragen.map((f) => {
    const zeilen = [`- [${f.aktiv ? "x" : " "}] **${f.id}** · ${eine(f.art)} · ${f.erwartet.map((p) => `\`${p}\``).join(", ")}`];
    if (f.suche !== undefined) zeilen.push(`\t- suche: ${eine(f.suche)}`);
    if (f.chat !== undefined) zeilen.push(`\t- chat: ${eine(f.chat)}`);
    return zeilen.join("\n");
  }).join("\n");
}

// ── Maße ────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** 1-basierter Rang der ersten erwarteten Notiz in `liste`, `null`, wenn keine darin steht. */
export function rangVon(liste: readonly string[], erwartet: readonly string[]): number | null {
  const i = liste.findIndex((p) => erwartet.includes(p));
  return i < 0 ? null : i + 1;
}

export interface Masse {
  /** gezählte Fälle (gültig; ungültige stehen nicht darin) */
  n: number;
  r1: number;
  r5: number;
  r10: number;
  mrr: number;
}

/** Recall@1/5/10 (Anteil der Fälle mit Rang ≤ k) und MRR (Mittel von 1/Rang, 0 für „nicht in der Liste“). Leere Eingabe: alles NaN,
 *  nicht 0: „nichts gemessen“ ist kein Ergebnis von null Prozent (CORE-TEST-19). */
export function masse(raenge: readonly (number | null)[]): Masse {
  const n = raenge.length;
  if (n === 0) return { n: 0, r1: NaN, r5: NaN, r10: NaN, mrr: NaN };
  const anteil = (k: number): number => raenge.filter((r) => r !== null && r <= k).length / n;
  const mrr = raenge.reduce<number>((s, r) => s + (r === null ? 0 : 1 / r), 0) / n;
  return { n, r1: anteil(1), r5: anteil(5), r10: anteil(10), mrr };
}

/** Quantil (0..1) mit linearer Interpolation; leere Liste NaN. */
export function quantil(werte: readonly number[], q: number): number {
  if (werte.length === 0) return NaN;
  const s = [...werte].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return (s[lo] ?? NaN) + ((s[hi] ?? NaN) - (s[lo] ?? NaN)) * (pos - lo);
}

// ── Prüfer ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

export type Teil = "suche" | "chat" | "verwandte";
export const TEIL_NAME: Record<Teil, string> = { suche: "Suche", chat: "Chat-Kontext", verwandte: "Verwandte Notizen" };

/** Was der Läufer für einen Fall gesehen hat. `liste` ist genau die Auswahl, die das Plugin zeigt (Suche: k Treffer über minSim; Chat:
 *  die automatischen Kontextnotizen; Verwandte: das Panel). `voll` ist der Rang derselben Anfrage ohne k, minSim und Ausschluss, nur für
 *  den Grund eines Fehlschlags. */
export interface Fall {
  teil: Teil;
  arm: string;
  id: string;
  /** `null`: ungültig (erwartete Notiz nicht im Index, kein Text für diesen Teil, Endpunkt-Fehler), mit Grund in `ungueltig` */
  liste: string[] | null;
  erwartet: string[];
  voll?: { rang: number; score: number } | null;
  ungueltig?: string;
  einbettenMs?: number;
  durchlaufMs?: number;
}

export interface Urteil {
  teil: Teil;
  arm: string;
  id: string;
  /** `null` = ungültig (zählt nicht in die Maße) */
  bestanden: boolean | null;
  rang: number | null;
  grund: string;
}

/** Schwelle je Teil: bis zu welchem Rang ein Fall als bestanden gilt. Suche und Verwandte: unter den ersten 10 (Brief: „B unter den 10
 *  nächsten Nachbarn von A“); Chat: in der Kontextauswahl überhaupt (sie ist höchstens `chatK` lang). */
export function schwelle(teil: Teil, chatK: number, schwellen: Partial<Record<Teil, number>> = {}): number {
  return schwellen[teil] ?? (teil === "chat" ? Math.max(chatK, 0) : 10);
}

const zahl = (x: number): string => x.toFixed(3).replace(".", ",");

/** Bewertet einen Fall mit Grund. Der Grund nennt bei einem Fehlschlag, woran es lag: zu weit hinten, unter der Mindestähnlichkeit, nicht
 *  in der Liste trotz gutem Rang (Ausschluss), oder ganz ohne Treffer. */
export function pruefe(fall: Fall, opts: { chatK: number; minSim: number; schwellen?: Partial<Record<Teil, number>> }): Urteil {
  const basis = { teil: fall.teil, arm: fall.arm, id: fall.id };
  if (fall.liste === null) return { ...basis, bestanden: null, rang: null, grund: `ungültig: ${fall.ungueltig ?? "ohne Grund"}` };
  const grenze = schwelle(fall.teil, opts.chatK, opts.schwellen);
  const rang = rangVon(fall.liste, fall.erwartet);
  if (rang !== null && rang <= grenze) return { ...basis, bestanden: true, rang, grund: `Rang ${rang} von ${fall.liste.length}` };
  if (rang !== null) return { ...basis, bestanden: false, rang, grund: `Rang ${rang}, Schwelle ${grenze}` };
  const v = fall.voll;
  if (!v) return { ...basis, bestanden: false, rang: null, grund: `nicht in der Liste (${fall.liste.length} Treffer), voller Rang unbekannt` };
  const warum = v.score < opts.minSim ? `Score ${zahl(v.score)} unter minSim ${zahl(opts.minSim)}`
    : v.rang > fall.liste.length ? `hinter dem Listenende (${fall.liste.length})`
    : "trotz Rang ausgeschlossen";
  return { ...basis, bestanden: false, rang: null, grund: `nicht in der Liste: voller Rang ${v.rang}, ${warum}` };
}

// ── Tabelle ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface Zeile {
  teil: Teil;
  arm: string;
  masse: Masse;
  ungueltig: number;
  bestanden: number;
  einbettenMedianMs: number;
  durchlaufMedianMs: number;
}

const prozent = (x: number): string => (Number.isNaN(x) ? "–" : `${(x * 100).toFixed(1).replace(".", ",")} %`);
const ms = (x: number): string => (Number.isNaN(x) ? "–" : x < 10 ? x.toFixed(2).replace(".", ",") : String(Math.round(x)));

/** Fasst die Urteile und Fälle zu Zeilen zusammen: je Teil und Arm eine Zeile, in der Reihenfolge Suche, Chat, Verwandte. */
export function zeilen(faelle: readonly Fall[], urteile: readonly Urteil[]): Zeile[] {
  const schluessel = (t: Teil, a: string): string => `${t}\u0000${a}`;
  const gruppen = new Map<string, { teil: Teil; arm: string; faelle: Fall[]; urteile: Urteil[] }>();
  for (const f of faelle) {
    const k = schluessel(f.teil, f.arm);
    if (!gruppen.has(k)) gruppen.set(k, { teil: f.teil, arm: f.arm, faelle: [], urteile: [] });
    gruppen.get(k)?.faelle.push(f);
  }
  for (const u of urteile) gruppen.get(schluessel(u.teil, u.arm))?.urteile.push(u);
  const reihenfolge: Teil[] = ["suche", "chat", "verwandte"];
  return [...gruppen.values()]
    .sort((a, b) => reihenfolge.indexOf(a.teil) - reihenfolge.indexOf(b.teil))
    .map((g) => {
      const gueltig = g.urteile.filter((u) => u.bestanden !== null);
      return {
        teil: g.teil,
        arm: g.arm,
        masse: masse(gueltig.map((u) => u.rang)),
        ungueltig: g.urteile.length - gueltig.length,
        bestanden: gueltig.filter((u) => u.bestanden).length,
        einbettenMedianMs: quantil(g.faelle.flatMap((f) => (f.einbettenMs === undefined ? [] : [f.einbettenMs])), 0.5),
        durchlaufMedianMs: quantil(g.faelle.flatMap((f) => (f.durchlaufMs === undefined ? [] : [f.durchlaufMs])), 0.5),
      };
    });
}

/** Die Auswertung als Markdown-Tabelle, eine Zeile je Teil und Arm. */
export function tabelle(z: readonly Zeile[]): string {
  const kopf = "| Teil | Arm | n | ungültig | bestanden | Recall@1 | Recall@5 | Recall@10 | MRR | Einbetten ms (Median) | Durchlauf ms (Median) |";
  const trenn = "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|";
  const reihen = z.map((r) => `| ${TEIL_NAME[r.teil]} | ${r.arm} | ${r.masse.n} | ${r.ungueltig} | ${r.bestanden} | ${prozent(r.masse.r1)} | ${prozent(r.masse.r5)} | ${prozent(r.masse.r10)} | ${Number.isNaN(r.masse.mrr) ? "–" : zahl(r.masse.mrr)} | ${ms(r.einbettenMedianMs)} | ${ms(r.durchlaufMedianMs)} |`);
  return [kopf, trenn, ...reihen].join("\n");
}

// ── Anfrage-Präfix (erster Varianten-Arm) ───────────────────────────────────────────────────────────────────────────────

/** Aufgabe und Vorlage der Anfrage für Qwen3-Embedding laut Modellkarte (huggingface.co/Qwen/Qwen3-Embedding-8B, Abschnitt Usage:
 *  `get_detailed_instruct(task, query)` = `Instruct: {task}\nQuery:{query}`, Beispielaufgabe für Websuche). Dokumente bekommen keinen
 *  Präfix. Am Endpunkt nicht geprüft: ob Ollama oder LM Studio selbst schon eine Vorlage anwendet, ist offen (Abgleich 2026-11-25). */
export const QWEN3_AUFGABE = "Given a web search query, retrieve relevant passages that answer the query";
export function qwen3Praefix(aufgabe: string = QWEN3_AUFGABE): string {
  return `Instruct: ${aufgabe}\nQuery:`;
}

/** Ein Präfix von der Befehlszeile: `\n` und `\t` als Escape-Folge werden zu Zeilenumbruch und Tabulator. */
export function praefixAusArgument(roh: string): string {
  return roh.replace(/\\n/g, "\n").replace(/\\t/g, "\t");
}

// ── Adressen ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Ist `ip` (IPv4 oder IPv6, ohne Klammern) eine Adresse dieses Rechners oder eines privaten Netzes? Erlaubt: Loopback (127/8, ::1),
 *  RFC 1918 (10/8, 172.16/12, 192.168/16), Link-local (169.254/16, fe80::/10), IPv6 ULA (fc00::/7) und der Bereich 100.64/10 (RFC 6598,
 *  den VPNs wie Tailscale für ihre Geräte nutzen). Eine IPv4-gemappte IPv6-Adresse (`::ffff:a.b.c.d`) gilt wie ihre IPv4-Adresse. Alles
 *  andere, auch eine unlesbare Eingabe, ist nicht privat. */
export function istPrivateAdresse(ip: string): boolean {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip.replace(/^::ffff:/i, ""));
  if (v4) {
    const o = v4.slice(1, 5).map(Number);
    if (o.some((x) => x > 255)) return false;
    const [a = -1, b = -1] = o;
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }
  const h = ip.toLowerCase();
  if (!h.includes(":")) return false;
  if (h === "::1") return true;
  const erstes = parseInt(h.split(":")[0] || "0", 16);
  if (Number.isNaN(erstes)) return false;
  return (erstes & 0xfe00) === 0xfc00 || (erstes & 0xffc0) === 0xfe80;
}

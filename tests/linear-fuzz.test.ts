/**
 * Linearität der Funktionen, die Notizentext und Modellantworten beim Umformulieren lesen (ReDoS-Konvention, CORE-TEST-26 (b)): der erschöpfende Fuzz
 * `pruefeLinearFuzz` aus dem Kit-Testmodul, dazu die festen Eingaben, die früher quadratisch waren. Gemessen wird ein Quotient t(50 000)/t(10 000), keine Millisekunden.
 *
 * Geprüft sind `extractLinks` und `maskProtected` (Text der Auswahl) und `restore` (Antwort des Modells mit Platzhaltern). Die Zerlegung selbst liefert
 * code-kit `listProtectedSpans`; gemessen wird hier der ganze Weg, den vault-rag geht (vorangestellter Zeilenumbruch, Schnitte, Platzhalter).
 * Die Gegenprobe (eine absichtlich quadratische Fassung wird rot) steht am Ende dieser Datei.
 */
import { describe, expect, it } from "vitest";
import { lastGeschuetzt, type LinearProbeSkipKontext } from "./vendor/kit/linear-probe";
import { extractLinks, maskProtected } from "../src/protect_markup";

const FUZZ_MS = 180_000;

/** Befund als lesbarer Text, damit eine rote Zeile ohne Nachlesen verständlich ist (CORE-TEST-14). */
const befund = (r: { verdaechtig: ReadonlyArray<{ message: string }> }): string => r.verdaechtig.map((v) => v.message).join("\n");
// Unter hoher Rechnerlast misst die Probe nichts und der Test wird übersprungen statt rot oder grün (`lastGeschuetzt`, CORE-TEST-19).
const fuzz = (ctx: LinearProbeSkipKontext, fn: (s: string) => unknown, alphabet: readonly string[], maxLaenge = 3): void => {
  const f = lastGeschuetzt(ctx).pruefeLinearFuzz(fn, { alphabet, maxLaenge });
  expect(f.linear, befund(f)).toBe(true);
  // Eine Bilanz ohne Messung ist kein Erfolg (CORE-TEST-19).
  expect(f.gemessen, "der Fuzz hat Eingaben gemessen").toBeGreaterThan(20);
};

// Links, Embeds, Code, Kommentare und die Zeichen, an denen eine Zerlegung zurückspringen könnte.
const MARKUP = ["[[", "]]", "![[", "|", "`", "```\n", "\n", "<!--", "%%", "x"];

describe("Auswahl aus der Notiz", () => {
  it("extractLinks: Fuzz über Links, Embeds, Code, Kommentare und Zeilenumbruch", (ctx) => {
    fuzz(ctx, extractLinks, MARKUP, 2);
  }, FUZZ_MS);

  it("maskProtected: Fuzz über Links, Embeds, Code, Kommentare und Zeilenumbruch", (ctx) => {
    fuzz(ctx, (s) => maskProtected(s).masked, MARKUP, 2);
  }, FUZZ_MS);

  // Gemessen 2026-11-19 (kp2d): `[[[[[…` und ein langer Backtick-Lauf waren in der eigenen Fassung quadratisch.
  it("feste Eingaben: [[[[[… und ein langer Backtick-Lauf", (ctx) => {
    const p = lastGeschuetzt(ctx);
    for (const einheit of ["[", "`"]) {
      for (const fn of [extractLinks, (s: string) => maskProtected(s).masked]) {
        const r = p.pruefeLinear(fn, (n: number) => einheit.repeat(n) + "x");
        expect(r.linear, r.message).toBe(true);
      }
    }
  }, FUZZ_MS);
});

describe("Antwort des Modells", () => {
  it("restore: Fuzz über Platzhalter-Bruchstücke in der Antwort", (ctx) => {
    const { restore } = maskProtected("a [[Ziel]] b `code` c");
    fuzz(ctx, (s) => restore(s), ["ZQX", "QXZ", "0", "1", "ZQX0QXZ", "x"]);
  }, FUZZ_MS);
});

describe("Gegenprobe: der Fuzz kann rot werden (CORE-TEST-01)", () => {
  /** Absichtlich quadratisch: dieselbe Form wie `body.replace(/\n*$/, …)`; das `]]` dahinter hält den Lauf vom Textende fern, sonst trifft `$` sofort. */
  const quadratisch = (s: string): string => s.replace(/\n*$/, "\n\n");

  it("pruefeLinearFuzz meldet die quadratische Form als Verdacht", (ctx) => {
    const f = lastGeschuetzt(ctx).pruefeLinearFuzz((s) => quadratisch(`[[a]]\n${s}\n]]`), { alphabet: ["\n", "x"], maxLaenge: 1, verschachtelt: false });
    expect(f.linear).toBe(false);
    expect(f.verdaechtig.map((v) => v.einheit)).toContain("\n");
  }, FUZZ_MS);
});

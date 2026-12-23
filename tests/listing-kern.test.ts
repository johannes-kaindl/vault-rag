import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { bisRuhig, ERSATZFRAGEN, fremdeModelle, ollamaHat, rangUrteil, SUCHFRAGE, titelWoerter, wortsucheFindet } from "../scripts/listing-kern";

const ordner = join(__dirname, "..", "docs", "images", "fixture", "listing", "notes", "Notes");
const notizen = readdirSync(ordner).map((f) => ({ name: f.replace(/\.md$/, ""), text: readFileSync(join(ordner, f), "utf-8") }));

describe("listing: Beispielnotizen", () => {
  it.each([SUCHFRAGE, ...ERSATZFRAGEN])("Obsidians Wortsuche findet nichts zu „%s“", (frage) => {
    expect(wortsucheFindet(notizen, frage)).toEqual([]);
  });

  it("die Suchfrage teilt mit keinem Titel ein Wort, „forget“ und „book“ stehen in keiner Notiz", () => {
    expect(titelWoerter(notizen.map((n) => n.name), SUCHFRAGE)).toEqual([]);
    expect(notizen.filter((n) => /forg[eo]t|book/i.test(n.text)).map((n) => n.name)).toEqual([]);
  });

  it("Titel und Zeilen bleiben kurz", () => {
    const lang = notizen.flatMap((n) => [n.name, ...n.text.replace(/\[\[|\]\]/g, "").split("\n")]).filter((z) => z.length > 24);
    expect(lang).toEqual([]);
  });
});

describe("listing: Urteile", () => {
  it("Wortsuche verlangt jedes Wort, auch als Wortteil", () => {
    expect(wortsucheFindet([{ name: "A", text: "forgetting books" }, { name: "B", text: "forget" }], "forget book")).toEqual(["A"]);
  });
  it("Rangfolge", () => {
    expect(rangUrteil(["Spaced repetition", "a", "b"])).toBeNull();
    expect(rangUrteil(["Bread baking", "a", "b"])).toContain("Bread baking");
    expect(rangUrteil(["Spaced repetition"])).toContain("1 Treffer");
  });
  it("Ollama und LM Studio", () => {
    expect(ollamaHat({ models: [{ name: "x:1b" }] }, "x:1b")).toBe(true);
    expect(ollamaHat({}, "x:1b")).toBe(false);
    expect(fremdeModelle(JSON.stringify([{ identifier: "e", type: "embedding" }, { identifier: "a" }, { identifier: "b" }]), "a")).toEqual(["b"]);
  });
});

describe("listing: Ruhe vor dem Aufräumen", () => {
  const zeit = { ruheMs: 40, fristMs: 400, schrittMs: 5 };
  it("wartet, bis nicht mehr geschrieben wird", async () => {
    let n = 0;
    expect(await bisRuhig(() => String(Math.min(n++, 5)), zeit)).toBe(true);
    expect(n).toBeGreaterThan(6);
  });
  it("meldet einen Ordner, der nie zur Ruhe kommt", async () => {
    let n = 0;
    expect(await bisRuhig(() => String(n++), zeit)).toBe(false);
  });
});

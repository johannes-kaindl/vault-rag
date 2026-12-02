import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Unter 400 px zeigen die Hub-Tabs nur das Icon (`iconOnlyBelow`): zwei Tabs mit demselben Zeichen sind dann nicht zu unterscheiden.
 * Gemessen 2026-12-02 am Bild: `wand` und `wand-2` zeichnet Obsidian 1.15.1 beide als Zauberstab mit Funken.
 */
const GLEICHES_ZEICHEN: Record<string, string> = { wand: "wand-sparkles", "wand-2": "wand-sparkles" };

describe("Hub-Tabs", () => {
  it("jeder Tab hat ein eigenes Zeichen", () => {
    const src = join(__dirname, "..", "src");
    const icons = readdirSync(src).filter((f) => f.endsWith(".ts"))
      .flatMap((f) => [...readFileSync(join(src, f), "utf8").matchAll(/readonly icon = "([a-z0-9-]+)"/g)].map((m) => GLEICHES_ZEICHEN[m[1]] ?? m[1]));
    expect(icons).toHaveLength(6);
    expect(new Set(icons).size).toBe(icons.length);
  });
});

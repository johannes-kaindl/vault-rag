import { describe, it, expect, vi } from "vitest";
import { TFile } from "obsidian";
import VaultRagPlugin from "../src/main";
import { IntegratorStore } from "../src/integrator_store";
import { hashText } from "../src/integrator";

/** Welle 40: ein Annehmen wartet bis zu 3 s auf Obsidians Speichern. Wird der Vorschlag in dieser Zeit neu berechnet, darf das alte Annehmen dessen Hash nicht überschreiben (der nächste Klick gälte sonst als veraltet). */
const PFAD = "n.md";
function aufbau() {
  let platte = "# n\n";
  const store = new IntegratorStore();
  const vorschlag = (text: string, hash = hashText(text)) => store.upsert({ notePath: PFAD, noteHash: hash, createdAt: 1, stale: false, links: [{ path: "a.md", score: 1 }, { path: "b.md", score: 1 }] } as never);
  vorschlag(platte);
  let dazwischen: () => void = () => undefined;
  const datei = Object.assign(new (TFile as unknown as new () => object)(), { path: PFAD });
  const fake = {
    integratorStore: store,
    saveIntegratorStore: vi.fn(async () => undefined),
    writeLinkInto: (text: string) => ({ ok: true, changed: true, content: `${text}[[a]]\n` }),
    app: {
      workspace: { getLeavesOfType: () => [] },
      vault: { getAbstractFileByPath: () => datei, process: async (_f: unknown, fn: (t: string) => string) => { platte = fn(platte); dazwischen(); return platte; } },
    },
  };
  const annehmen = () => (VaultRagPlugin.prototype as unknown as { acceptLink(this: unknown, p: string, t: string): Promise<{ kind: string }> }).acceptLink.call(fake, PFAD, "a.md");
  return { store, vorschlag, annehmen, setzeDazwischen: (f: () => void) => { dazwischen = f; }, platte: () => platte };
}

describe("acceptLink", () => {
  it("zieht den Hash auf den geschriebenen Text nach", async () => {
    const a = aufbau();
    expect((await a.annehmen()).kind).toBe("written");
    expect(a.store.get(PFAD)?.noteHash).toBe(hashText(a.platte()));
  });

  it("lässt den Hash eines währenddessen neu berechneten Vorschlags stehen", async () => {
    const a = aufbau();
    a.setzeDazwischen(() => { a.vorschlag("neuer Text der Notiz"); });
    expect((await a.annehmen()).kind).toBe("written");
    expect(a.store.get(PFAD)?.noteHash).toBe(hashText("neuer Text der Notiz"));
  });
});

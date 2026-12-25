import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { echteAdressen, nimmtVerbindungAn, ohneEchteEndpunkte, type StagingSettings } from "../scripts/staging-endpunkte";

const fixture = JSON.parse(readFileSync(join(__dirname, "../docs/images/fixture/plugin/settings.json"), "utf8")) as StagingSettings;
const adressen = (s: StagingSettings): string[] => [...s.embeddingEndpoints, ...s.chatEndpoints].map((z) => z.url);
let server: Server | null = null;
afterEach(async () => { const s = server; server = null; if (s) await new Promise((r) => s.close(r)); });

/** Ein Server, der Anfragen zählt: steht für ein laufendes Ollama. */
async function lauscher(): Promise<{ url: string; anfragen: () => number }> {
  let n = 0;
  const s = createServer((_, res) => { n++; res.end("{}"); });
  server = s;
  await new Promise<void>((r) => { s.listen(0, "127.0.0.1", r); });
  return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, anfragen: () => n };
}

describe("Endpunkte des Staging-Vaults", () => {
  it("das Fixture trägt in Zeile 1 echte Adressen, der Staging-Vault keine davon", () => {
    expect(fixture.embeddingEndpoints[0]?.url).toBe("http://localhost:11434");
    expect(fixture.chatEndpoints[0]?.url).toBe("http://localhost:1234");
    const s = ohneEchteEndpunkte(fixture);
    for (const echt of [fixture.embeddingEndpoints[0]!.url, fixture.chatEndpoints[0]!.url]) expect(adressen(s)).not.toContain(echt);
  });

  it("alles außer der Adresse bleibt: Modellnamen, Zeilenzahl, übrige Einstellungen; das Fixture selbst bleibt unverändert", () => {
    const vorher = JSON.stringify(fixture);
    const s = ohneEchteEndpunkte(fixture);
    const ohneUrl = (x: StagingSettings): unknown => ({ ...x, embeddingEndpoints: x.embeddingEndpoints.map((z) => z.model), chatEndpoints: x.chatEndpoints.map((z) => z.model) });
    expect(ohneUrl(s)).toEqual(ohneUrl(fixture));
    expect(JSON.stringify(fixture)).toBe(vorher);
  });

  it("jede Zeile hat eine eigene Adresse", () => {
    const a = adressen(ohneEchteEndpunkte(fixture));
    expect(new Set(a).size).toBe(a.length);
  });

  it("nennt eine Adresse echt, wenn sie antwortet, und schickt dafür keine Anfrage", async () => {
    const l = await lauscher();
    expect(await echteAdressen([l.url, "http://127.0.0.1:1"], fixture)).toEqual([l.url]);
    expect(l.anfragen()).toBe(0);
  });

  it("nennt die Fixture-Adresse echt, auch wenn dort gerade nichts läuft", async () => {
    const still: StagingSettings = { ...fixture, embeddingEndpoints: [{ url: "http://127.0.0.1:1" }], chatEndpoints: [] };
    expect(await nimmtVerbindungAn("http://127.0.0.1:1")).toBe(false);
    expect(await echteAdressen(["http://127.0.0.1:1"], still)).toEqual(["http://127.0.0.1:1"]);
  });
});

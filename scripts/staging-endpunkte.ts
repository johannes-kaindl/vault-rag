/**
 * Endpunkte des Staging-Vaults. Bis der Smoke-Treiber die Listen auf seinen Stub umschaltet, gilt, was in der `data.json` steht, und ein
 * Teillauf, der das Umschalten vergisst, spricht sie bis zum Ende an: Am 2026-12-25 kamen so im Protokoll von Ollama rund 20 Einbettungen
 * je Teillauf (`--only eigenschaften`) beim echten Modell an. `fresh-vault` stellt Zeile 1 deshalb auf einen toten Port, dann geht auch
 * nach einem solchen Fehler nichts hinaus.
 */
import { createConnection } from "node:net";

export interface EndpunktZeile { url: string; model?: string }
export interface StagingSettings { embeddingEndpoints: EndpunktZeile[]; chatEndpoints: EndpunktZeile[]; [feld: string]: unknown }

/** Auf diesen Ports lauscht nichts; Zeile 2 des Fixtures nutzt schon 11435 und 1235, gleiche Adressen in zwei Zeilen wären eine andere Lage. */
export const TOTE_ADRESSE = { embeddingEndpoints: "http://localhost:11436", chatEndpoints: "http://localhost:1236" } as const;

/** Die Fixture-Einstellungen mit toter Zeile 1 in beiden Listen. Modellnamen bleiben: am Embedding-Modell hängt der Index. */
export function ohneEchteEndpunkte(s: StagingSettings): StagingSettings {
  const tot = (zeilen: EndpunktZeile[], url: string): EndpunktZeile[] => zeilen.map((z, i) => (i === 0 ? { ...z, url } : { ...z }));
  return { ...s, embeddingEndpoints: tot(s.embeddingEndpoints, TOTE_ADRESSE.embeddingEndpoints), chatEndpoints: tot(s.chatEndpoints, TOTE_ADRESSE.chatEndpoints) };
}

/** Nimmt unter dieser Adresse jemand eine Verbindung an? Nur der Verbindungsaufbau, keine Anfrage: ein Modell-Server lädt davon nichts. */
export function nimmtVerbindungAn(url: string, fristMs = 1000): Promise<boolean> {
  const u = new URL(url);
  const port = Number(u.port || (u.protocol === "https:" ? 443 : 80));
  return new Promise((fertig) => {
    const s = createConnection({ host: u.hostname.replace(/^\[|\]$/g, ""), port });
    const ende = (ja: boolean): void => { s.destroy(); fertig(ja); };
    s.setTimeout(fristMs, () => { ende(false); });
    s.once("connect", () => { ende(true); });
    s.once("error", () => { ende(false); });
  });
}

/** Welche der eingestellten Adressen sind echt: Zeile 1 des Fixtures (auch wenn dort gerade nichts läuft) oder eine, die antwortet. */
export async function echteAdressen(eingestellt: readonly string[], fixture: StagingSettings, fristMs?: number): Promise<string[]> {
  const ausFixture = new Set([fixture.embeddingEndpoints[0]?.url, fixture.chatEndpoints[0]?.url]);
  const urteil = await Promise.all(eingestellt.map(async (url) => ausFixture.has(url) || await nimmtVerbindungAn(url, fristMs)));
  return eingestellt.filter((_, i) => urteil[i]);
}

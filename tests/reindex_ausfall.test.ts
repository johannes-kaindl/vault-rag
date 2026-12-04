import { describe, it, expect } from "vitest";
import { StampGap } from "../src/stamp_gap";
import { LiveIndexer } from "../src/vendor/kit/live-indexer";
import type { VectorIndex } from "../src/vendor/kit/vector-index";
import { DIM, A, B, pfadeBis, vektoren, aufbauen, container, unveraendert, faellt, abDerZweitenAnfrage, HELD } from "./reindex_aufbau";
import type { Embedder } from "../src/vendor/kit/embeddings-client";
import type { Optionen } from "./reindex_aufbau";

/**
 * Ausfall des Embedding-Endpunkts während des Voll-Reindex (code-kit 0.104.0, `report.held`) und die Wege, auf denen ein Abbruch nichts schreiben darf.
 * `main.ts` ist die Kante: gerufen werden die ECHTEN Methoden aus dem Prototyp auf einem Objekt, das nur ihre Mitglieder trägt, mit echtem `LiveIndexer`,
 * echter `PendingQueue` und einem Speicher-Adapter als Platte.
 */

describe("Endpunktausfall während des Voll-Reindex, Modell unverändert", () => {
  const pfade = pfadeBis(50);

  it("der Endpunkt wirft bei jeder Anfrage: jede Zeile bleibt auf der Platte und im Suchindex, mit ihrem alten Vektor", async () => {
    const x = await aufbauen({ pfade, platte: A, modell: A, embed: faellt });
    await x.lauf();
    const c = container(x.platte);
    expect(c.paths).toEqual(pfade);
    expect(pfade.map(c.achse)).toEqual(pfade.map(() => "alt"));
    expect((x.fake.index as VectorIndex).paths).toEqual(pfade);
    expect(x.fake.lastReindex).toBe("failed");
    expect(x.wartend()).toEqual(pfade);
    expect(x.meldungen()[0]).toBe("Vault indexed: 0 notes. 50 could not be embedded and are queued for a retry. 50 of them keep their previous entry.");
  });

  it("Ausfall nach der ersten Gruppe: die erste ist neu, der Rest behält seine Zeile, incomplete statt ok", async () => {
    const x = await aufbauen({ pfade, platte: A, modell: A, embed: abDerZweitenAnfrage });
    await x.lauf();
    const c = container(x.platte);
    expect(c.paths).toEqual(pfade);
    expect(pfade.map(c.achse)).toEqual(pfade.map((_p, i) => (i < 32 ? "neu" : "alt")));
    expect(x.fake.lastReindex).toBe("incomplete");
    expect(x.wartend()).toEqual(pfade.slice(32));
  });

  it("eine behaltene Zeile ohne Stempel zählt weiter als ungestempelt, die neu berechneten nicht", async () => {
    const x = await aufbauen({ pfade, platte: A, modell: A, embed: abDerZweitenAnfrage });
    x.li.init(x.suchindex!);   // Bestand ohne Stempel
    const gap = x.fake.stampGap as StampGap;
    gap.load(pfade, undefined);
    await x.lauf();
    expect(gap.view(50)).toEqual({ kind: "some", unstamped: 18, total: 50 });
  });
});

describe("gehaltener Reindex (Modellwechsel): der bisherige Suchindex bleibt", () => {
  const pfade = pfadeBis(50);

  it("der Endpunkt wirft bei jeder Anfrage: Container und Suchindex bleiben, wie sie waren", async () => {
    const x = await aufbauen({ pfade, platte: A, modell: B, embed: faellt });
    await x.lauf();
    expect(unveraendert(x)).toBe(true);
    expect(x.fake.index).toBe(x.suchindex);
    expect(x.bericht().held).toBe(true);
    expect(x.fake.lastReindex).toBe("failed");
    expect(x.wartend()).toEqual(pfade);
    expect(x.meldungen()[0]).toContain(HELD);
    expect(x.fake.snapshotIndex).not.toHaveBeenCalled();
  });

  it("Ausfall nach der ersten Gruppe: nichts geschrieben, nie ok, nur die Gescheiterten warten", async () => {
    const x = await aufbauen({ pfade, platte: A, modell: B, embed: abDerZweitenAnfrage });
    await x.lauf();
    expect(unveraendert(x)).toBe(true);
    expect(x.fake.index).toBe(x.suchindex);
    expect(x.fake.lastReindex).toBe("incomplete");
    expect(x.wartend()).toEqual(pfade.slice(32));
    expect(x.meldungen()[0]).toContain(HELD);
  });

  it("der Indexer ist danach wieder aus dem Suchindex gesät, mit den Stempeln von vor dem Lauf", async () => {
    const x = await aufbauen({ pfade, platte: A, modell: B, embed: abDerZweitenAnfrage });
    await x.lauf();
    const li = x.fake.liveIndexer as LiveIndexer;
    expect(li.buildIndex().paths).toEqual(pfade);
    expect(li.buildIndex().vectorFor("n000.md")![0]).toBeGreaterThan(0.9);   // alter Vektor, nicht der des abgebrochenen Wechsels
    expect(li.stampsSnapshot()).toEqual(x.stamps);
  });

  it("wurde der Indexer während des Laufs ersetzt, wird der Ersatz aus dem Suchindex gesät", async () => {
    let ersatz: LiveIndexer | null = null;
    const x = await aufbauen({ pfade, platte: A, modell: B, embed: (t, n) => {
      if (n === 1) { ersatz = new LiveIndexer(x.platte as never, "_vaultrag", { ping: async () => true, embed: faellt } as unknown as Embedder, B, { dim: DIM }); x.fake.liveIndexer = ersatz; }
      return abDerZweitenAnfrage(t, n);
    } });
    await x.lauf();
    expect(x.fake.liveIndexer).toBe(ersatz);
    expect(ersatz!.buildIndex().paths).toEqual(pfade);
    expect(ersatz!.stampsSnapshot()).toEqual(x.stamps);
  });

  it("der nächste Lauf mit wieder erreichbarem Endpunkt schreibt den neuen Index vollständig", async () => {
    let tot = true;
    const x = await aufbauen({ pfade, platte: A, modell: B, embed: (t) => (tot ? faellt() : vektoren(1)(t)) });
    await x.lauf();
    tot = false;
    await x.lauf();
    const c = container(x.platte);
    expect(c.modell).toBe(B);
    expect(c.paths).toEqual(pfade);
    expect(x.fake.lastReindex).toBe("ok");
  });

  it("nie geladener Index über unlesbarem Container: nichts geschrieben, der Indexer bleibt gesperrt", async () => {
    const x = await aufbauen({ pfade, platte: "kaputt", modell: B, embed: abDerZweitenAnfrage });
    await x.lauf();
    expect(unveraendert(x)).toBe(true);
    expect(x.bericht()).toMatchObject({ held: true, atRisk: null });
    expect(x.fake.index).toBeNull();
    expect((x.fake.liveIndexer as LiveIndexer).isReady()).toBe(false);
    expect(x.fake.lastReindex).toBe("incomplete");
  });

  it("Umbenennen während des Wechsels: der neue Pfad steht nur in report.failed, wartet, und der Nachzug bettet ihn ein", async () => {
    const x = await aufbauen({ pfade, platte: A, modell: B, embed: (t, n) => {
      if (n === 1) { x.weg.add("n040.md"); x.neu.add("umbenannt.md"); x.li.rename("n040.md", "umbenannt.md"); }
      return vektoren(1)(t);
    } });
    await x.lauf();
    expect(container(x.platte).paths).not.toContain("umbenannt.md");   // keine Zeile des alten Modells unter dem neuen Namen
    expect(x.wartend()).toEqual(["umbenannt.md"]);
    expect(x.bericht().held).toBe(false);
    expect(x.bericht().failed).toContain("umbenannt.md");
    expect(x.fake.lastReindex).toBe("incomplete");
    await x.drain();
    const c = container(x.platte);
    expect(c.modell).toBe(B);
    expect(c.achse("umbenannt.md")).toBe("neu");
    expect(x.wartend()).toEqual([]);
  });
});

describe("abgebrochener Voll-Reindex, den die Sperre des Kits nicht deckt", () => {
  const pfade = pfadeBis(50);
  const mitAbbruch = (o: Pick<Optionen, "platte" | "modell" | "speicher">) => {
    const x: Promise<Awaited<ReturnType<typeof aufbauen>>> = aufbauen({ pfade, ...o, embed: async (t) => { (await x).abbrechen(); return vektoren(1)(t); } });
    return x;
  };

  it("unlesbarer Container, vollständiger eigener Bestand: das Kit hält nicht, geschrieben wird trotzdem nichts", async () => {
    const x = await mitAbbruch({ platte: "kaputt", modell: A, speicher: A });
    await x.lauf();
    expect(unveraendert(x)).toBe(true);
    expect(x.bericht()).toMatchObject({ cancelled: true, held: false });
    expect(x.fake.index).toBe(x.suchindex);
    expect(x.fake.lastReindex).toBe("cancelled");
    expect(x.meldungen()[0]).toBe("Indexing stopped after 32 of 50 notes. The index on disk cannot be read right now, so nothing was written.");
  });

  it("Container eines anderen Modells, vollständiger eigener Bestand: das Kit hält nicht, der fremde Index bleibt", async () => {
    const x = await mitAbbruch({ platte: A, modell: B, speicher: B });
    await x.lauf();
    expect(unveraendert(x)).toBe(true);
    expect(x.bericht()).toMatchObject({ cancelled: true, held: false });
    expect(x.fake.index).toBe(x.suchindex);
    expect(x.fake.lastReindex).toBe("cancelled");
    expect(x.meldungen()[0]).toContain("built with a different embedding model");
  });

  it("gehalten und abgebrochen: last_reindex bleibt cancelled, der Indexer ist wieder aus dem Suchindex gesät", async () => {
    const x = await mitAbbruch({ platte: A, modell: B });
    await x.lauf();
    expect(unveraendert(x)).toBe(true);
    expect(x.bericht()).toMatchObject({ cancelled: true, held: true });
    expect(x.fake.index).toBe(x.suchindex);
    expect(x.fake.lastReindex).toBe("cancelled");
    expect(x.meldungen()[0]).toContain(HELD);
  });
});

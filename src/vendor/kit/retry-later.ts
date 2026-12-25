// vendored from obsidian-kit@0.170.0, src/pure/retry-later.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Gescheitertes später wieder versuchen, je Schlüssel mit eigenem, wachsendem Abstand: Was immer scheitert, fragt nicht pausenlos, und alles andere wartet nicht mit.
 *
 *  `state` beschreibt, worauf sich der Fehlschlag bezog (Stempel der Datei, Server, Modell). Passt er nicht mehr, gilt das Warten nicht, und der Abstand beginnt von vorn. */
export interface RetryLater {
  /** Darf dieser Schlüssel jetzt versucht werden? Ja, wenn er nie scheiterte, sein Abstand um ist oder `state` ein anderer ist. */
  due(key: string, state: string): boolean;
  failed(key: string, state: string): void;
  /** Gelungen, weggefallen, oder es lag nicht an ihm. */
  forget(key: string): void;
  clear(): void;
}

/** `waits`: Abstände in Millisekunden nach dem ersten, zweiten … Fehlschlag; der letzte gilt weiter. */
export function createRetryLater(waits: readonly [number, ...number[]], now: () => number = () => Date.now()): RetryLater {
  const entries = new Map<string, { count: number; until: number; state: string }>();
  return {
    due(key, state) {
      const e = entries.get(key);
      return e === undefined || e.state !== state || now() >= e.until;
    },
    failed(key, state) {
      const e = entries.get(key), count = e?.state === state ? e.count + 1 : 1;
      entries.set(key, { count, until: now() + (waits[Math.min(count, waits.length) - 1] ?? waits[0]), state });
    },
    forget: (key) => { entries.delete(key); },
    clear: () => { entries.clear(); },
  };
}

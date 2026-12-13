/** Zwischenspeicher der Dokument-Vektoren auf der Platte: Kopf `VRV1` + Breite, dann je Eintrag 32 Byte Schlüssel (SHA-256) und float32-Werte.
 *  Nur angehängt. Ein angeschnittener letzter Eintrag (Abbruch mitten im Schreiben) wird abgeschnitten, sonst läse jeder spätere versetzt. */
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { VektorSpeicher } from "./varianten-lib";

const MARKE = "VRV1";
const KOPF = 8;

export function dateiSpeicher(datei: string): VektorSpeicher & { anzahl(): number } {
  const da = new Map<string, Float32Array>();
  let breite = 0;
  if (existsSync(datei)) {
    // Blockweise: der Speicher eines großen Vaults liegt über 1 GB, `readFileSync` endet bei 2 GiB.
    const groesse = statSync(datei).size;
    const fd = openSync(datei, "r");
    let ab = KOPF;
    try {
      const kopf = Buffer.alloc(KOPF);
      if (readSync(fd, kopf, 0, KOPF, 0) < KOPF || kopf.toString("latin1", 0, 4) !== MARKE) throw new Error(`${datei} ist kein Vektor-Zwischenspeicher`);
      breite = kopf.readUInt32LE(4);
      const satz = 32 + breite * 4;
      const b = Buffer.alloc(satz * 1024);
      while (ab + satz <= groesse) {
        const n = Math.min(1024, Math.floor((groesse - ab) / satz));
        if (readSync(fd, b, 0, n * satz, ab) !== n * satz) throw new Error(`${datei}: kurz gelesen`);
        for (let e = 0; e < n; e++) {
          const v = new Float32Array(breite);
          for (let i = 0; i < breite; i++) v[i] = b.readFloatLE(e * satz + 32 + i * 4);
          da.set(b.toString("hex", e * satz, e * satz + 32), v);
        }
        ab += n * satz;
      }
    } finally {
      closeSync(fd);
    }
    if (ab < groesse) truncateSync(datei, ab);
  }
  return {
    anzahl: () => da.size,
    lies: (s) => da.get(s),
    schreibe(eintraege) {
      if (eintraege.length === 0) return;
      if (breite === 0) {
        breite = eintraege[0]!.vektor.length;
        const kopf = Buffer.alloc(KOPF);
        kopf.write(MARKE, "latin1");
        kopf.writeUInt32LE(breite, 4);
        mkdirSync(dirname(datei), { recursive: true });
        writeFileSync(datei, kopf);
      }
      const satz = 32 + breite * 4;
      const b = Buffer.alloc(eintraege.length * satz);
      eintraege.forEach((e, n) => {
        if (e.vektor.length !== breite) throw new Error(`Vektor mit ${e.vektor.length} Werten, der Speicher hält ${breite}`);
        b.write(e.schluessel, n * satz, 32, "hex");
        e.vektor.forEach((x, i) => b.writeFloatLE(x, n * satz + 32 + i * 4));
      });
      appendFileSync(datei, b);
      for (const e of eintraege) da.set(e.schluessel, e.vektor);
    },
  };
}

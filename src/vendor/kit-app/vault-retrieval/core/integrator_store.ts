// vendored from obsidian-kit@0.131.0, src/apps/vault-retrieval/core/integrator_store.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Inbox des Integrators: Vorschlaege je Notiz + Ablehnungs-Gedaechtnis. Reines Zustandsobjekt,
// obsidian-frei; Datei-I/O in main.ts (Plugin-Ordner, geraete-lokal — Spec E5).

export interface LinkCandidate { path: string; score: number }
export interface LinkProposal {
  notePath: string;
  /** djb2 des Notiztexts zur Berechnungszeit — Stale-Guard beim Annehmen. */
  noteHash: number;
  createdAt: number;
  links: LinkCandidate[];
  stale: boolean;
}
export interface IntegratorState {
  version: 1;
  proposals: Record<string, LinkProposal>;
  rejected: Record<string, string[]>;
}
export const INTEGRATOR_FILE = "integrator.json";

export class IntegratorStore {
  private state: IntegratorState;

  constructor(state?: IntegratorState) {
    this.state = state ?? { version: 1, proposals: {}, rejected: {} };
  }

  static parse(json: string): IntegratorState {
    const raw = JSON.parse(json) as Partial<IntegratorState>;
    if (raw.version !== 1) throw new Error(`integrator.json: unbekannte version ${String(raw.version)}`);
    return { version: 1, proposals: raw.proposals ?? {}, rejected: raw.rejected ?? {} };
  }

  upsert(p: LinkProposal): void {
    if (p.links.length === 0) { delete this.state.proposals[p.notePath]; return; }
    this.state.proposals[p.notePath] = { ...p, links: p.links.map(l => ({ ...l })) };
  }
  get(path: string): LinkProposal | undefined { return this.state.proposals[path]; }
  list(): LinkProposal[] { return Object.values(this.state.proposals).sort((a, b) => b.createdAt - a.createdAt); }
  count(): number { return Object.keys(this.state.proposals).length; }

  resolve(path: string, target: string, outcome: "accepted" | "rejected"): void {
    const p = this.state.proposals[path];
    if (p) {
      p.links = p.links.filter(l => l.path !== target);
      if (p.links.length === 0) delete this.state.proposals[path];
    }
    if (outcome === "rejected") {
      const set = new Set(this.state.rejected[path] ?? []);
      set.add(target);
      this.state.rejected[path] = [...set];
    }
  }
  rejectedFor(path: string): Set<string> { return new Set(this.state.rejected[path] ?? []); }
  markStale(path: string): void { const p = this.state.proposals[path]; if (p) p.stale = true; }
  updateHash(path: string, hash: number): void {
    const p = this.state.proposals[path];
    if (p) { p.noteHash = hash; p.stale = false; }
  }
  /** Nur die Karte dieser Notiz weg (alter Vorschlag erledigt): das Ablehnungs-Gedächtnis bleibt, sonst tauchten
   *  abgelehnte Ziele beim nächsten Berechnen wieder auf. */
  clearProposal(path: string): void { delete this.state.proposals[path]; }
  /** Notiz gelöscht: ihre Karte, ihr Ablehnungs-Gedächtnis UND jede Erwähnung als Ziel anderer Karten/Ablehnungen
   *  gehen weg (sonst listet eine Karte weiter die tote Datei und annehmen schriebe einen toten Link). Meldet, ob sich
   *  etwas geändert hat — nur dann muss der Aufrufer speichern. */
  remove(path: string): boolean {
    let changed = false;
    if (path in this.state.proposals) { delete this.state.proposals[path]; changed = true; }
    if (path in this.state.rejected) { delete this.state.rejected[path]; changed = true; }
    for (const [notePath, p] of Object.entries(this.state.proposals)) {
      const links = p.links.filter(l => l.path !== path);
      if (links.length === p.links.length) continue;
      changed = true;
      if (links.length === 0) delete this.state.proposals[notePath]; else p.links = links;
    }
    for (const [notePath, targets] of Object.entries(this.state.rejected)) {
      if (!targets.includes(path)) continue;
      changed = true;
      const rest = targets.filter(x => x !== path);
      if (rest.length === 0) delete this.state.rejected[notePath]; else this.state.rejected[notePath] = rest;
    }
    return changed;
  }
  /** Notiz umbenannt/verschoben: Karte und Gedächtnis ziehen um, und jede Erwähnung als Ziel folgt. Meldet, ob sich
   *  etwas geändert hat. */
  rename(oldPath: string, newPath: string): boolean {
    let changed = false;
    const p = this.state.proposals[oldPath];
    if (p) { delete this.state.proposals[oldPath]; this.state.proposals[newPath] = { ...p, notePath: newPath }; changed = true; }
    const r = this.state.rejected[oldPath];
    if (r) { delete this.state.rejected[oldPath]; this.state.rejected[newPath] = r; changed = true; }
    for (const q of Object.values(this.state.proposals)) {
      for (const l of q.links) if (l.path === oldPath) { l.path = newPath; changed = true; }
    }
    for (const [notePath, targets] of Object.entries(this.state.rejected)) {
      if (targets.includes(oldPath)) { this.state.rejected[notePath] = targets.map(x => (x === oldPath ? newPath : x)); changed = true; }
    }
    return changed;
  }
  serialize(): string { return JSON.stringify(this.state); }
}

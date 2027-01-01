// vendored from obsidian-kit@0.178.0, src/apps/vault-retrieval/obsidian/smart_apply.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// smart_apply.ts — Orchestrator for the Smart Apply feature. Pure-core, no obsidian import.
import {
  parseFrontmatter,
  mergeFrontmatter,
  diffFrontmatter,
  rowsAsWritten,
  assertParseable,
  valueEquals,
  FmRow,
  ParsedFrontmatter,
  FmAssignedValue,
} from "../core/frontmatter";
import {
  parseTemplate,
  detectType,
  extractType,
  SuggestionSource,
  TypeSuggestion,
  TemplateSpec,
} from "../core/template_matcher";
import {
  splitBlocks,
  buildRestructurePrompt,
  parseAssignment,
  reconcileAssignment,
  reconcileAdditions,
  permutationCheck,
  assembleBody,
  assemblePieces,
  joinPieces,
  pieceOrigin,
  CheckResult,
  SourceBlock,
  Addition,
  Assignment,
  ApplyMode,
} from "../core/note_restructurer";
import type { ChatClient } from "./chat_client";
import { MODE_SMART_APPLY } from "../core/request_profile";
import { t } from "../../../kit/i18n";
import { isTruncated } from "../../../kit/sampling-profiles";
import { newTurnId } from "./lab_client";
import { errorMessage } from "../../../kit/error-message";
import { FrontmatterRebuildError, rebuildFrontmatter } from "../../../kit/frontmatter-rebuild";
import { quietPlaced } from "../../../kit/quiet-places";
import type { ParseYaml } from "../../../kit/quiet-marks";

// ── Public types ──────────────────────────────────────────────────────────────

export interface SmartApplyParams {
  model: string;
  /** Das Budget des PLUGINS (Einstellung): Text der Budget-Befunde und `max_tokens` der Verbindung
   *  im Modus `structured` (das Kit kann es auf die Reserve der Familie anheben). */
  maxTokens: number;
}

export interface SmartApplyDeps {
  read: (path: string) => Promise<string>;
  /** Tauscht den Text der Notiz `expected` gegen `next`, atomar: `true` = ersetzt, `false` = die Notiz trägt im Augenblick des Schreibens nicht mehr `expected`
   *  (nichts geschrieben). Wirft, wenn die Notiz fehlt oder das Schreiben scheitert. Kein Lesen, `await`, Schreiben: was dazwischen in der Notiz geschähe, ginge verloren. */
  swap: (path: string, expected: string, next: string) => Promise<boolean>;
  listTemplates: () => Promise<string[]>;
  embed: (text: string) => Promise<Float32Array>;
  search: (vec: Float32Array, opts: { k: number; minSim: number; exclude: string[] }) => { path: string; score: number }[];
  typeOf: (path: string) => Promise<string | null>;
  /** Der wirksame Vorlagenordner, vom RAG-Vote ausgeschlossen (`DetectDeps.templateDir`). */
  templateDir: () => Promise<string>;
  /** `app`-Referenz nur für das llm-lab-Tracing (`readLabApi`) — obsidian-frei gehalten,
   *  deshalb `unknown` statt eines `App`-Imports (siehe `lab_client.ts`). */
  app: () => unknown;
  /** Obsidians `parseYaml`: der Leser, der die geschriebene Notiz später liest. */
  parseYaml: ParseYaml;
}

export interface SectionDiff {
  heading: string;
  blockIds: string[];
  /** SEAM-VERTRAG: original heading/first-line text of assigned block(s), NOT raw block-id list */
  provenance: string | null;
}

export interface ApplyProposal {
  notePath: string;
  templatePath: string;
  type: string;
  originalText: string;
  proposedText: string;
  fmRows: FmRow[];
  sectionDiff: SectionDiff[];
  unassigned: SourceBlock[];
  detection: { source: SuggestionSource; confidence: "no" | "likely" | "confirmed" };
  checks: CheckResult[];
  hardOk: boolean;
  reasoning: string;
  mode: ApplyMode;
  additions: Addition[];
  assembly: AssemblyContext;
  selection: ApplySelection;
}

export interface ApplyResult {
  written: boolean;
  reason?: "stale" | "blocked";
  undo?: () => Promise<void>;
  /** Re-applies exactly the text that was written (the final selection + auditTrail), NOT the
   *  preview proposal.proposedText — lets the UI toggle Undo ↔ Redo after an apply. */
  redo?: () => Promise<void>;
}

// ── Non-deterministic mode: granular re-assembly ──────────────────────────────

export interface ApplySelection { inferredKeys: Set<string>; additionIds: Set<string> }

/** The building blocks a proposal carries so the text can be rebuilt without another LLM call. */
export interface AssemblyContext {
  tpl: TemplateSpec;
  original: ParsedFrontmatter;
  assignment: Assignment;
  blocks: SourceBlock[];
  additions: Addition[];
  /** Die Notiz, wie sie vor dem Anwenden dasteht: ihre unveränderten Felder und ihre eigenen Abfragen bleiben, wie sie sind. */
  note: string;
  parseYaml: ParseYaml;
}

/**
 * Default granular selection: every inferred frontmatter key and every addition whose
 * confidence !== "niedrig" (hoch+mittel ON, niedrig OFF).
 */
export function defaultSelection(ctx: AssemblyContext): ApplySelection {
  const inferredKeys = new Set<string>();
  for (const [key, entry] of Object.entries(ctx.assignment.frontmatter)) {
    if (entry.source === "inferred" && entry.confidence !== "niedrig") {
      inferredKeys.add(key);
    }
  }
  const additionIds = new Set<string>();
  for (const add of ctx.additions) {
    if (add.confidence !== "niedrig") additionIds.add(add.id);
  }
  return { inferredKeys, additionIds };
}

/**
 * Pure re-assembler: rebuilds the proposed note text from a granular selection, without
 * another LLM call. Composes mergeFrontmatter → rebuildFrontmatter + assemblePieces.
 *
 * Was das Modell liefert, bleibt Text: Feldwerte gehen durch `rebuildFrontmatter`, der Text darunter durch `quietPlaced`. Eigenes ist, was aus der Notiz oder aus der Vorlage kommt, auch an einem neuen Platz.
 */
export function assembleProposedText(ctx: AssemblyContext, sel: ApplySelection, auditTrail: boolean): string {
  const merged = mergeFrontmatter(ctx.tpl.keys, ctx.tpl.fmDefaults, ctx.original, ctx.assignment.frontmatter, {
    acceptInferred: sel.inferredKeys,
    auditTrail,
  });
  const isNew = (key: string): boolean => ![ctx.original.data[key], ctx.tpl.fmDefaults[key]].some((own) => own !== undefined && valueEquals(own, merged.data[key]));
  const foreign = merged.order.filter((key) => ctx.assignment.frontmatter[key]?.value === merged.data[key] && isNew(key));
  const fmText = rebuildFrontmatter(ctx.note, merged, foreign, ctx.parseYaml);
  const pieces = assemblePieces(
    ctx.tpl,
    ctx.assignment,
    ctx.blocks,
    ctx.additions.filter((a) => sel.additionIds.has(a.id)),
    auditTrail,
  );
  const { source, origin } = pieceOrigin(pieces, ctx.tpl, ctx.blocks, ctx.original.body);
  return fmText + quietPlaced(joinPieces(pieces), source, origin, { keep: "", around: { before: fmText, after: "" } });
}

// ── Internal helpers ──────────────────────────────────────────────────────────

function normalizeStr(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

// ── SmartApply class ──────────────────────────────────────────────────────────

export class SmartApply {
  private controller: AbortController | null = null;

  constructor(
    private deps: SmartApplyDeps,
    private client: () => ChatClient,
    private params: () => SmartApplyParams = () => ({ model: '', maxTokens: 2048 }),
  ) {}

  /** Aborts any in-flight propose() call. */
  abort(): void {
    this.controller?.abort();
  }

  /** Detection: calls detectType() with the deps — real TypeSuggestion, never hardcoded */
  async detect(notePath: string): Promise<TypeSuggestion> {
    return detectType(notePath, this.deps);
  }

  /**
   * Core orchestration method. Exactly ONE stream per call.
   * SEAM-VERTRAG (7): onToken/onReasoning forwarded into the single client().stream() call
   * SEAM-VERTRAG (3): detection = real TypeSuggestion from this.detect(notePath)
   * SEAM-VERTRAG (4): sectionDiff[].provenance = original heading/first-line text of assigned block(s)
   */
  async propose(
    notePath: string,
    templatePath: string,
    mode: ApplyMode,
    onToken: (t: string) => void,
    onReasoning: (t: string) => void,
    signal?: AbortSignal,
    preDetection?: TypeSuggestion,
    onContentReset?: () => void,
  ): Promise<ApplyProposal> {
    this.controller = new AbortController();
    // If caller passed an external signal, forward its abort into our controller
    if (signal) {
      signal.addEventListener("abort", () => this.controller?.abort(), { once: true });
    }
    try {
    // Step 1: detection — real TypeSuggestion (use provided pre-detection or detect fresh)
    const detection = preDetection ?? await this.detect(notePath);

    // Step 2: read original note
    const originalText = await this.deps.read(notePath);

    // Step 3: parse original
    const originalParsed = parseFrontmatter(originalText);
    // Ein Wert, der nur aus `# Satz` besteht (so schreibt „Vorlage annotieren“), ist leer. Alles andere bleibt Zeichen für Zeichen: `#ff0000`, `#projekt` und `C # Grundlagen` sind Text der Notiz.
    for (const [key, value] of Object.entries(originalParsed.data)) if (typeof value === "string" && /^#\s/.test(value)) originalParsed.data[key] = "";
    // `type` trägt nie ein `#`: dahinter steht die Anleitung aus der Vorlage.
    if (typeof originalParsed.data["type"] === "string" && originalParsed.data["type"] !== "") originalParsed.data["type"] = extractType(originalText) ?? originalParsed.data["type"];

    // Step 4: read + parse template
    const tplText = await this.deps.read(templatePath);
    const tpl = parseTemplate(tplText);

    // Step 5: split blocks
    const blocks = splitBlocks(originalParsed.body);

    // Step 5b: Vorlage ohne erkennbare Ueberschriften → hier ist Schluss, und zwar VOR dem
    // Modell. `reconcileAssignment` prueft die Ueberschrift jeder Section gegen `tpl.sections`;
    // ist die Menge leer, wandert JEDE Zuordnung nach `unassigned` — auch eine fehlerfreie.
    // Das Modell zu fragen kostet dann nur Zeit und Tokens fuer ein Ergebnis, das strukturell
    // leer sein MUSS. Entscheidend ist die zweite Haelfte: `sectionDiff`/`unassigned` bleiben
    // leer, damit die Summenzeile kein „0 von N zugeordnet" behauptet — genau diese Anzeige
    // war von einem Modell-Versagen nicht zu unterscheiden und wurde als solches fehlgedeutet.
    if (tpl.sections.length === 0) {
      const emptyAssignment: Assignment = { version: 1, sections: [], unassigned: [], frontmatter: {} };
      const assembly: AssemblyContext = { tpl, original: originalParsed, assignment: emptyAssignment, blocks, additions: [], note: originalText, parseYaml: this.deps.parseYaml };
      return {
        notePath,
        templatePath,
        type: tpl.type,
        originalText,
        proposedText: originalText,
        fmRows: [],
        sectionDiff: [],
        unassigned: [],
        detection: { source: detection.source, confidence: detection.confidence },
        checks: [{ id: "template-no-sections", ok: false, detail: t("smartApply.check.templateNoSections") }],
        hardOk: false,
        reasoning: "",
        mode,
        additions: [],
        assembly,
        selection: defaultSelection(assembly),
      };
    }

    // Step 6: build prompt
    const messages = buildRestructurePrompt(tpl, blocks, mode);

    // Der System-Prompt ist hier ueber Aufrufe stabil: `buildRestructurePrompt` baut ihn
    // ausschliesslich aus i18n-Bausteinen und dem Schema, ohne Notiz- oder Vorlageninhalt
    // (gemessen 2026-08-23: 958 Zeichen bei deutscher Oberflaeche, 884 bei englischer —
    // die System-Nachricht besteht ausschliesslich aus i18n-Bausteinen, deshalb ist der
    // Hash je Sprache ein anderer. Innerhalb einer Sprache bleibt er konstant). Deshalb ist
    // die ganze System-Nachricht der stabile Anteil — anders als beim Chat.
    const promptTemplate = messages.find(m => m.role === "system")?.content;

    // Step 7: stream — exactly ONE stream call
    const p = this.params();
    const { content, reasoning, finishReason } = await this.client().stream(
      messages,
      onToken,
      onReasoning,
      this.controller.signal,
      // contextPaths traegt auch templatePath: Ueberschriften, guidance und fmDefaults-
      // Beispiele im Prompt (Step 6, buildRestructurePrompt) stammen aus der Vorlage, nicht
      // nur aus der Notiz — wer seinen Vorlagen-Ordner ausschliesst, soll dessen Inhalt nicht
      // trotzdem aufgezeichnet bekommen.
      { model: p.model, mode: MODE_SMART_APPLY, restoreContent: "json", ...(onContentReset ? { onContentReset } : {}), trace: { feature: "smart-apply", app: this.deps.app(), contextPaths: [notePath, templatePath], turnId: newTurnId(), ...(promptTemplate ? { promptTemplate } : {}) } },
    );

    // Ins Token-Budget gelaufen: das erklaert einen anschliessenden Fehlschlag und nennt die
    // Stellschraube. Bewusst NUR als Begleit-Befund zu einem echten Fehlschlag — eine
    // abgeschnittene Antwort, die sich vollstaendig verwerten laesst, ist kein Fehler
    // (Uebernahme aus vault-crews 0.9.3). Er geht daher nie in `hardOk` ein.
    // Zwei Ausgaenge, weil dieselbe Klasse zwei verschiedene Auswege hat: lief das Budget
    // waehrend der ANTWORT aus, hilft nur ein groesseres; ging es fuer die DENKPHASE drauf
    // (content leer, reasoning voll), ist Thinking abzuschalten der naeherliegende Griff —
    // gemessen 2026-08-23: 14.083 Zeichen Reasoning, Antwort leer, 105,9 s ohne Ergebnis.
    // Der spezifische Befund ERSETZT den generischen; zwei Zeilen ueber eine Ursache, die
    // verschiedene Stellschrauben nennen, schicken den Nutzer an die falsche.
    const budgetImDenkenVerbraucht =
      isTruncated(finishReason) && content.trim() === "" && (reasoning ?? "").trim() !== "";
    const truncationCheck = (): CheckResult[] => {
      if (!isTruncated(finishReason)) return [];
      return budgetImDenkenVerbraucht
        ? [{ id: "reasoning-consumed-budget", ok: false, detail: t("smartApply.check.reasoningBudget", String(p.maxTokens)) }]
        : [{ id: "output-truncated", ok: false, detail: t("smartApply.check.outputTruncated", String(p.maxTokens)) }];
    };

    // Step 8: parse assignment
    const assignment = parseAssignment(content);

    if (!assignment) {
      // Assignment parse failed → hardOk false, build minimal proposal
      const checks: CheckResult[] = [
        { id: "assignment-parse", ok: false, detail: t("smartApply.check.assignmentParse") },
        ...truncationCheck(),
      ];
      const emptyAssignment: Assignment = { version: 1, sections: [], unassigned: [], frontmatter: {} };
      const assembly: AssemblyContext = { tpl, original: originalParsed, assignment: emptyAssignment, blocks, additions: [], note: originalText, parseYaml: this.deps.parseYaml };
      return {
        notePath,
        templatePath,
        type: tpl.type,
        originalText,
        proposedText: originalText,
        fmRows: [],
        sectionDiff: [],
        unassigned: [],
        detection: { source: detection.source, confidence: detection.confidence },
        checks,
        hardOk: false,
        reasoning,
        mode,
        additions: [],
        assembly,
        selection: defaultSelection(assembly),
      };
    }

    const parseCheck: CheckResult = { id: "assignment-parse", ok: true };

    // Step 8b: reconcile — move blocks under non-template headings to unassigned
    const reconciled = reconcileAssignment(tpl, assignment);

    // Step 9: permutation check
    const permCheck = permutationCheck(blocks.map((b) => b.id), reconciled);

    // Step 10: soft check fm-source — gate fabricated values.
    // Mode gating (Task 8): in every mode but "additiv", any FM value with source "inferred"
    // is treated as "content" — so it is subject to the SAME literal-match gate below (this
    // is today's behavior, generalized to the schema-v2 "inferred" source). In "additiv"
    // mode, "inferred" values are left as-is (with their confidence) and bypass this gate:
    // only "content" values must be a literal substring of the note.
    const bodyText = originalParsed.body;
    const existingFmValues = Object.values(originalParsed.data).flat().join(" ");
    const haystack = normalizeStr(bodyText + " " + existingFmValues);

    const preGateFm: Record<string, FmAssignedValue> =
      mode !== "additiv"
        ? Object.fromEntries(
            Object.entries(reconciled.frontmatter).map(([k, v]) =>
              v.source === "inferred" ? [k, { source: "content", value: v.value }] : [k, v],
            ),
          )
        : reconciled.frontmatter;

    let fmSourceOk = true;
    const gatedFm = { ...preGateFm };
    for (const key of Object.keys(gatedFm)) {
      const entry = gatedFm[key]!;
      if (entry.source === "content" && entry.value.trim() !== "") {
        const needle = normalizeStr(entry.value);
        if (!haystack.includes(needle)) {
          gatedFm[key] = { source: "empty", value: "" };
          fmSourceOk = false;
        }
      }
    }

    const fmSourceCheck: CheckResult = { id: "fm-source", ok: fmSourceOk };

    // Update reconciled assignment with gated values
    const cleanedAssignment = { ...reconciled, frontmatter: gatedFm };

    // Step 10b: mode gating for additions (Task 8). "deterministisch" discards ALL
    // additions (today's behavior has no concept of additions). "additiv" keeps only
    // additions whose targetHeading matches a real template section (reconcileAdditions);
    // any dropped addition is reported via a SOFT "additions-target" check (does not
    // block hardOk).
    const rawAdditions = assignment.additions ?? [];
    let additions: Addition[] = [];
    let additionsTargetCheck: CheckResult | null = null;
    if (mode === "additiv") {
      const { kept, dropped } = reconcileAdditions(tpl, rawAdditions);
      additions = kept;
      additionsTargetCheck = {
        id: "additions-target",
        ok: dropped.length === 0,
        ...(dropped.length > 0
          ? { detail: t("smartApply.check.additionsDropped", dropped.map((d) => d.targetHeading).join(", ")) }
          : {}),
      };
    }

    // Step 11: merge frontmatter
    const mergedFm = mergeFrontmatter(tpl.keys, tpl.fmDefaults, originalParsed, cleanedAssignment.frontmatter);

    // Step 12: assertParseable — throws on failure
    let fmRoundtripCheck: CheckResult;
    try {
      assertParseable(mergedFm);
      fmRoundtripCheck = { id: "fm-roundtrip", ok: true };
    } catch (err) {
      // Der Selbst-Check kommt aus dem vendorten frontmatter.ts und wirft deutsche Prosa
      // ohne Diskriminator; die Datei hängt in 11 Repos, ein Kit-Release dafür wäre
      // unverhältnismäßig. Die Aussage ist deshalb übersetzt, die Originalmeldung
      // läuft als erkennbar technischer Anhang mit — sie nennt den betroffenen Key und
      // ist das einzige Material für einen Bug-Report.
      fmRoundtripCheck = {
        id: "fm-roundtrip",
        ok: false,
        detail: t("smartApply.check.fmRoundtripFailed", errorMessage(err)),
      };
      const checks: CheckResult[] = [parseCheck, permCheck, fmRoundtripCheck, fmSourceCheck, ...truncationCheck()];
      if (additionsTargetCheck !== null) checks.push(additionsTargetCheck);
      const assembly: AssemblyContext = { tpl, original: originalParsed, assignment: cleanedAssignment, blocks, additions, note: originalText, parseYaml: this.deps.parseYaml };
      return {
        notePath,
        templatePath,
        type: tpl.type,
        originalText,
        proposedText: originalText,
        fmRows: [],
        sectionDiff: [],
        unassigned: [],
        detection: { source: detection.source, confidence: detection.confidence },
        checks,
        hardOk: false,
        reasoning,
        mode,
        additions,
        assembly,
        selection: defaultSelection(assembly),
      };
    }

    // Step 13: does the body assemble? The text itself is built in step 19.
    let assembleError: string | null = null;
    try {
      assembleBody(tpl, cleanedAssignment, blocks);
    } catch (err) {
      assembleError = errorMessage(err);
    }

    // Step 15: diff frontmatter
    const fmRows = diffFrontmatter(originalParsed, mergedFm);

    // Step 15b (Task 8): mirror source/confidence onto matching fmRows for keys whose
    // FINAL (mode-gated) source is "inferred" — only possible in "additiv" mode, since
    // "deterministisch" already converted all inferred entries to content/empty above.
    // The base merge above never emits the inferred value itself (no acceptInferred) —
    // this only annotates the row so the UI can show it as "erschlossen".
    for (const row of fmRows) {
      const entry = cleanedAssignment.frontmatter[row.key];
      if (entry && entry.source === "inferred") {
        row.source = "inferred";
        row.confidence = entry.confidence;
      }
    }

    // Step 16: build sectionDiff — from template sections in template order
    const blockById = new Map(blocks.map((b) => [b.id, b.text]));
    const cleanedByHeading = new Map(cleanedAssignment.sections.map((s) => [s.heading, s.blocks]));
    const sectionDiff: SectionDiff[] = tpl.sections.map((sec) => {
      const secBlocks = cleanedByHeading.get(sec.heading) ?? [];
      const firstId = secBlocks[0];
      const provenance = firstId !== undefined ? (blockById.get(firstId) ?? null) : null;
      return { heading: sec.heading, blockIds: secBlocks, provenance };
    });

    // Step 16b: resolve unassigned block ids to SourceBlocks
    const unassigned: SourceBlock[] = cleanedAssignment.unassigned
      .map((id) => blocks.find((b) => b.id === id))
      .filter((b): b is SourceBlock => b !== undefined);

    // Step 17: collect checks
    const assembleCheck: CheckResult | null = assembleError !== null
      ? { id: "assemble", ok: false, detail: t("smartApply.check.assembleFailed", assembleError) }
      : null;
    const checks: CheckResult[] = [parseCheck, permCheck, fmRoundtripCheck, fmSourceCheck];
    if (additionsTargetCheck !== null) {
      checks.push(additionsTargetCheck);
    }
    if (assembleCheck !== null) {
      checks.push(assembleCheck);
    }

    // Step 18: hardOk — true iff assignment-parse + permutation + fm-roundtrip + assemble all
    // ok. "additions-target" is SOFT and never enters this formula (it does not block).
    const hardOk = parseCheck.ok && permCheck.ok && fmRoundtripCheck.ok && (assembleCheck === null || assembleCheck.ok);
    if (!hardOk) checks.push(...truncationCheck());

    // Step 19: build the AssemblyContext (Task 7 seam) + its default granular selection,
    // and re-derive proposedText from it — this is now the SOLE source of truth for the
    // preview text (mode-aware: additions/inferred FM only ever reach it when kept above).
    // Only attempted when hardOk; otherwise, and when a property of the note could not be kept, the text stays the original one.
    const assembly: AssemblyContext = { tpl, original: originalParsed, assignment: cleanedAssignment, blocks, additions, note: originalText, parseYaml: this.deps.parseYaml };
    const selection = defaultSelection(assembly);
    let finalProposedText = originalText;
    let rows = fmRows;
    let writable = hardOk;
    if (hardOk) {
      try {
        finalProposedText = assembleProposedText(assembly, selection, false);
        // Verglichen wird mit allen Vorschlägen: ein nicht angekreuzter ist keine Änderung, muss sich aber ankreuzen lassen.
        rows = rowsAsWritten(fmRows, originalText, assembleProposedText(assembly, { ...selection, inferredKeys: new Set(Object.keys(cleanedAssignment.frontmatter)) }, false));
      } catch (err) {
        // Nichts schreiben: Ein Feld der Notiz stünde danach anders da, ohne dass es jemand wollte. Die Prüfung nennt es.
        writable = false;
        finalProposedText = originalText;
        checks.push(err instanceof FrontmatterRebuildError
          ? { id: "fm-kept", ok: false, detail: t("smartApply.check.fieldsWouldChange", err.fields.join(", ")) }
          : { id: "assemble", ok: false, detail: t("smartApply.check.assembleFailed", errorMessage(err)) });
      }
    }

    return {
      notePath,
      templatePath,
      type: tpl.type,
      originalText,
      proposedText: finalProposedText,
      fmRows: rows,
      sectionDiff,
      unassigned,
      detection: { source: detection.source, confidence: detection.confidence },
      checks,
      hardOk: writable,
      reasoning,
      mode,
      additions,
      assembly,
      selection,
    };
    } finally {
      this.controller = null;
    }
  }

  /**
   * SOLE WRITER. Stale-Guard: tauscht `proposal.originalText` atomar gegen den fertigen Text (`deps.swap` prüft im selben Zug, ob die Notiz noch
   * genau den Stand der Berechnung trägt). Weicht sie ab → {written:false, reason:"stale"}.
   * If !proposal.hardOk → {written:false, reason:"blocked"}.
   * Else: build the final text FRESH from the granular selection (never the preview
   * proposal.proposedText — the user may have deselected inferred keys/additions after
   * the preview was rendered), then ein einziger Tausch, return
   * {written:true, undo, redo}. Rückgängig und Wiederholen tauschen ebenso und weigern sich, wenn die Notiz seither geändert wurde
   * (sonst überschrieben sie fremde Änderungen mit einem alten Stand).
   */
  async persistApply(proposal: ApplyProposal, selection: ApplySelection, auditTrail: boolean): Promise<ApplyResult> {
    if (!proposal.hardOk) {
      return { written: false, reason: "blocked" };
    }

    const finalText = assembleProposedText(proposal.assembly, selection, auditTrail);
    if (!(await this.deps.swap(proposal.notePath, proposal.originalText, finalText))) {
      return { written: false, reason: "stale" };
    }

    const originalText = proposal.originalText;
    const notePath = proposal.notePath;
    const tausche = async (von: string, nach: string): Promise<void> => {
      if (!(await this.deps.swap(notePath, von, nach))) throw new Error(t("smartApply.undoNoteChanged"));
    };

    return {
      written: true,
      undo: () => tausche(finalText, originalText),
      redo: () => tausche(originalText, finalText),
    };
  }
}

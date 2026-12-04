// vendored from obsidian-kit@0.118.0, src/obsidian/cli-actions.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** cli-actions — binds a plugin's actions to the Obsidian CLI (`Plugin.registerCliHandler`, Obsidian 1.12.2) under the contract of code-kit
 *  `pure/cli-contract`. A plugin describes its actions and hands them over once in `onload`; this module registers `<plugin-id>:status` and one
 *  command per action, checks what the CLI handed to the handler, resolves `path=`, `file=` and `folder=`, catches whatever the action throws
 *  and answers as readable text or, with `format=json`, as the envelope. The handler is a thin translator: an action calls the same function as
 *  the palette command, it does not carry the logic a second time.
 *
 *  What a plugin can rely on:
 *  - **An app without the API registers nothing and the plugin loads all the same.** `registerCliActions` never throws: not without
 *    `registerCliHandler`, not for a description the contract forbids, not when the app refuses a command name.
 *  - **Descriptions that contradict the contract are refused as a whole.** No action is registered then; `<plugin-id>:status` answers `failed`
 *    and names every defect, the same list comes back in `defects`, and one `console.error` says so. A plugin's own test asserts
 *    `expect(registered.defects).toEqual([])`.
 *  - **A dry run cannot write.** A writing action carries two functions, `preview` and `run`. With `dry-run` only `preview` is called.
 *  - **A writing action is called with a resolved scope or not at all.** Without one of its scope parameters the answer is `usage`; a `file=`
 *    name that fits more than one file is `usage` for a writing action (the design: an ambiguous name is an error there).
 *  - **No answer leaves outside the contract.** Unknown parameter: `usage`, never dropped. A thrown `CliActionError` keeps its code; anything
 *    else is `failed`, and for a writing action in a real run with `effect: "unknown"`. An outcome that contradicts the description (a reading
 *    action with an effect), a change without paths or text under a field named like a secret leaves as `failed`, not as a success.
 *  - With `format=json` the answer is the envelope and nothing else, on one line (`obsidian-shell run` reads the whole output as one object).
 *
 *  - **What the app guards, the CLI guards the same way, and the description says which guard it is.** `review: true` (the app promises a
 *    review before it writes): `run` is never called from the CLI; a real run calls `preview` and answers `needs-review` with it.
 *    `confirm: "delete" | "overwrite"` (the app asks a plain safety question): `run` is called only when the call carries the switch of that
 *    name; without it `preview` is called and the answer is `refused` with the preview. A preview that finds nothing to do is answered as
 *    `unchanged` in both cases. Where a review is promised case by case, the action has neither field: its `run` writes exactly the cases
 *    the app writes without asking and names the others in `needsReview`.
 *  - **The status command checks itself.** The state a plugin shows there is its positive list of settings and switches: short values only
 *    (true or false, a number, one line of text), and it has to show the place of every action that names one (`writesTo`). A status that
 *    breaks this answers `failed` and says why.
 *
 *  PROVISIONAL until the measurement at the real CLI is in (obsidian-shell stage 2, design section 11) and kept in one place each: which keys the
 *  CLI adds itself ({@link CLI_HOST_KEYS}), in which type a switch arrives (`textParams` takes `"true"` and `true`), and whether `required` is
 *  best declared to the CLI or only checked here (`flagsFor`). Not decided here at all: a time limit and long runs (start and poll).
 *
 *  New in the kit (2026-12-04, line cli-vertrag). No plugin carried a CLI binding before; the shape comes from the approved design and is formed
 *  at filename-sanitizer, epub-exporter and vault-retrieval. Tested against the mock only so far (`tests/cli-actions.test.ts`); the proof at the
 *  real CLI is the test bench `obsidian-shell plugin-check`. */

import { TFile, TFolder, normalizePath, type App, type Plugin } from "obsidian";
import {
  CLI_PARAM, CliActionError, checkCliParams, cliAnswer, cliAnswerOptionsFor, cliCommandName, cliErrorAnswer, cliErrorOf, cliFailureExtra, cliGuard,
  cliGuardError, cliOkEnvelope, cliParamsFor, cliStatusOutcome, cliStatusSpec, validateCliActions, validateCliStatus,
  type CliActionSpec, type CliFormat, type CliOutcome, type CliParamsCheck, type CliScope,
} from "../kit/cli-contract";

/** Keys the CLI itself puts into a handler's parameters and this module must not judge. PROVISIONAL: empty until the measurement says which
 *  keys arrive. */
export const CLI_HOST_KEYS: readonly string[] = [];

/** What the caller pointed an action at, resolved against the vault. */
export type CliTarget =
  | { kind: "file"; file: TFile; /** Which parameter named it. */ by: "path" | "file" }
  | { kind: "folder"; folder: TFolder }
  | { kind: "all" };

/** One call of an action, checked and resolved. */
export interface CliCall {
  app: App;
  /** The full command name, `<plugin-id>:<action>`. */
  command: string;
  /** The scope the caller gave. `null` only for an action that may be called without one (it then says in its answer what it referred to). */
  target: CliTarget | null;
  /** The action's own value parameters that were given. */
  values: Readonly<Record<string, string>>;
  /** The action's own switches, each `true` or `false`. */
  flags: Readonly<Record<string, boolean>>;
  format: CliFormat;
}

export type CliRun = (call: CliCall) => CliOutcome | Promise<CliOutcome>;

/** An action that only reads. Its outcome says `effect: "none"`. */
export interface CliReadAction extends CliActionSpec {
  writes: false;
  run: CliRun;
}

/** An action that writes, to the vault or (with `stateOnly`) to the plugin's own state. */
export interface CliWriteAction extends CliActionSpec {
  writes: true;
  dryRun: true;
  /** What `run` would do, without writing: the outcome carries the would-be `effect` (`unchanged` when there is nothing to do) and `paths`.
   *  Also what a guarded action answers with when it may not run (`review`, or `confirm` without its switch). */
  preview: CliRun;
  /** Does it. Never called with `dry-run`, never for an action with `review: true`, and for one with `confirm` only when the call carries
   *  the switch. */
  run: CliRun;
}

export type CliAction = CliReadAction | CliWriteAction;

export interface CliActionsOptions {
  /** The state the plugin shows on purpose in the status command: its positive list of settings and switches ("index ready", the export
   *  folder). Short values only: true or false, a number, one line of text. Never a secret, never text from notes or from a model. Every
   *  action with `writesTo` names a key of it. */
  state?: () => Record<string, unknown>;
}

export interface CliRegistration {
  /** `false` on an app without `registerCliHandler` (below 1.12.2): nothing was registered. */
  available: boolean;
  /** The command names that were registered, the status command first. */
  commands: string[];
  /** What kept actions from being registered, one sentence each; empty when everything is bound. */
  defects: string[];
}

type CliFlagMap = Record<string, { value?: string; description: string; required?: boolean }>;
type CliHandlerFn = (params: Record<string, string>) => Promise<string>;
type CliRegisterFn = (command: string, description: string, flags: CliFlagMap | null, handler: CliHandlerFn) => void;
type CliParamsOk = Extract<CliParamsCheck, { ok: true }>;

/** The files with the name of `file`, unless `given` is its exact vault path (with or without the extension). */
function filesNamedLike(app: App, file: TFile, given: string): TFile[] {
  const exact = normalizePath(given);
  if (exact === file.path || `${exact}.${file.extension}` === file.path) return [file];
  return app.vault.getFiles().filter((f) => f.name === file.name);
}

/**
 * Resolves the scope a caller gave against the vault. `path=` is an exact path to a file, `file=` a name resolved like a wikilink
 * (`metadataCache.getFirstLinkpathDest` from the vault root, as the core CLI does), `folder=` an exact path to a folder (`/` is the root).
 * Throws a `CliActionError`: `not-found` when nothing or the wrong kind is there, and for `ambiguousIsError` (writing actions) `usage` when the
 * `file=` name fits more than one file. `null` stays `null`.
 */
export function resolveCliTarget(app: App, scope: CliScope | null, ambiguousIsError = false): CliTarget | null {
  if (scope === null) return null;
  if (scope.kind === "all") return { kind: "all" };
  const given = scope.value;
  if (scope.kind === "folder") {
    const path = normalizePath(given);
    const found = path === "/" || path === "" ? app.vault.getRoot() : app.vault.getAbstractFileByPath(path);
    if (found instanceof TFolder) return { kind: "folder", folder: found };
    const what = found instanceof TFile ? `"${given}" is a file, not a folder` : `no folder at "${given}"`;
    throw new CliActionError("not-found", what, `${CLI_PARAM.folder}= takes the path of a folder from the vault root.`);
  }
  if (scope.kind === "path") {
    const found = app.vault.getAbstractFileByPath(normalizePath(given));
    if (found instanceof TFile) return { kind: "file", file: found, by: "path" };
    const what = found instanceof TFolder ? `"${given}" is a folder, not a file` : `no file at "${given}"`;
    throw new CliActionError("not-found", what, `${CLI_PARAM.path}= takes the exact path from the vault root, with the file extension.`);
  }
  const file = app.metadataCache.getFirstLinkpathDest(given, "");
  if (!(file instanceof TFile)) {
    throw new CliActionError("not-found", `no file named "${given}"`, `${CLI_PARAM.file}= resolves a name like a wikilink; ${CLI_PARAM.path}= takes an exact path.`);
  }
  if (ambiguousIsError) {
    const same = filesNamedLike(app, file, given);
    if (same.length > 1) {
      const shown = same.slice(0, 5).map((f) => f.path).join(", ");
      throw new CliActionError("usage", `"${given}" fits ${same.length} files`, `A writing action needs exactly one: give it with ${CLI_PARAM.path}= (${shown}${same.length > 5 ? ", …" : ""}).`);
    }
  }
  return { kind: "file", file, by: "file" };
}

/** Does a vault path lie in the scope? A folder scope holds what is inside the folder, at any depth, not the folder itself. */
export function cliInScope(target: CliTarget, path: string): boolean {
  if (target.kind === "all") return true;
  if (target.kind === "file") return target.file.path === path;
  return target.folder.isRoot() || path.startsWith(`${target.folder.path}/`);
}

/** The files of a scope: the one file, the files below a folder, or every file of the vault (notes and attachments alike). */
export function cliScopeFiles(app: App, target: CliTarget): TFile[] {
  if (target.kind === "file") return [target.file];
  return app.vault.getFiles().filter((f) => cliInScope(target, f.path));
}

/** How an answer names what it referred to: the path of the file, `folder <path>`, or `the whole vault`. */
export function cliTargetLabel(target: CliTarget): string {
  if (target.kind === "all") return "the whole vault";
  if (target.kind === "file") return target.file.path;
  return target.folder.isRoot() ? "the whole vault" : `folder ${target.folder.path}`;
}

/** What the CLI handed over, as text. PROVISIONAL: the typings promise strings (a switch is `"true"`); a `true` or a number is taken as its
 *  text, so the check below judges it instead of dropping it. */
function textParams(params: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof params !== "object" || params === null) return out;
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    out[key] = typeof value === "string" ? value : JSON.stringify(value);
  }
  return out;
}

/** The flags as the CLI's help shows them. PROVISIONAL: `required` is declared as described; if the CLI then refuses a call itself, before the
 *  handler and outside the contract's form, the measurement decides whether it stays declared. */
function flagsFor(spec: CliActionSpec): CliFlagMap {
  const flags: CliFlagMap = {};
  for (const p of cliParamsFor(spec)) flags[p.name] = { description: p.description, required: p.required, ...(p.value === undefined ? {} : { value: p.value }) };
  return flags;
}

function describeDefects(id: unknown, actions: readonly CliAction[], hasState: boolean): string[] {
  try {
    const defects = validateCliActions(typeof id === "string" ? id : "", actions);
    for (const action of actions) {
      const fns = action as unknown as { name?: unknown; writes?: unknown; run?: unknown; preview?: unknown; writesTo?: unknown };
      const label = `action "${String(fns.name)}"`;
      if (typeof fns.run !== "function") defects.push(`${label} has no run function`);
      if (fns.writes === true && typeof fns.preview !== "function") defects.push(`${label} writes but has no preview function for its dry run`);
      if (fns.writesTo !== undefined && !hasState) defects.push(`${label} names where it writes, but the plugin shows no state in its status`);
    }
    return defects;
  } catch (e) {
    return [`the action descriptions cannot be read: ${cliErrorOf(e).message}`];
  }
}

/** A real run of an action that may not run: only its preview is called. Nothing to do is an ordinary `unchanged`; anything else leaves as
 *  `needs-review` (a promised review) or `refused` (the confirm switch is missing), with the preview next to it. */
async function guarded(command: string, action: CliWriteAction, call: CliCall): Promise<CliOutcome> {
  const preview = await action.preview(call);
  if (preview.effect === "unchanged" && (preview.needsReview ?? []).length === 0) return preview;
  const { error, extra } = cliGuardError(command, action, preview);
  throw new CliActionError(error.code, error.message, error.hint, extra);
}

/**
 * Registers a plugin's actions at the CLI: `<plugin-id>:status` first, then `<plugin-id>:<name>` per action. Call it once in `onload`; the app
 * removes the handlers with the plugin. Never throws (see the module head): the result says what happened.
 */
export function registerCliActions(plugin: Plugin, actions: readonly CliAction[], options: CliActionsOptions = {}): CliRegistration {
  const id: string = plugin.manifest.id;
  const defects = describeDefects(id, actions, typeof options.state === "function");
  const register: unknown = (plugin as unknown as { registerCliHandler?: unknown }).registerCliHandler;
  if (typeof register !== "function") return { available: false, commands: [], defects };
  const commands: string[] = [];
  const refused = [...defects];

  type Produce = (check: CliParamsOk, command: string, previewOnly: () => void) => CliOutcome | Promise<CliOutcome>;
  const bind = (spec: CliActionSpec, produce: Produce): void => {
    const command = cliCommandName(id, spec.name);
    const handler: CliHandlerFn = async (params) => {
      let format: CliFormat = "text";
      // Nothing was asked to write: a dry run, or a guarded real run that calls nothing but the preview. A failure then claims no effect.
      let harmless = false;
      try {
        const check = checkCliParams(command, spec, textParams(params), { ignore: CLI_HOST_KEYS });
        format = check.format;
        if (!check.ok) return cliErrorAnswer(command, check.error, format);
        harmless = check.dryRun;
        return cliAnswer(command, await produce(check, command, () => { harmless = true; }), format, cliAnswerOptionsFor(spec, check.dryRun));
      } catch (e) {
        const error = cliErrorOf(e);
        try {
          return cliErrorAnswer(command, error, format, cliFailureExtra(spec, harmless, e));
        } catch {
          // what the error carried could not be written as JSON; the error itself always can
          return cliErrorAnswer(command, error, format, spec.writes && !harmless && error.code === "failed" ? { effect: "unknown" } : {});
        }
      }
    };
    try {
      (register as CliRegisterFn).call(plugin, command, spec.description, flagsFor(spec), handler);
      commands.push(command);
    } catch (e) {
      defects.push(`${command}: the app refused the registration: ${cliErrorOf(e).message}`);
    }
  };

  bind(cliStatusSpec(), (_check, command) => {
    if (refused.length > 0) {
      throw new CliActionError("failed", `the actions of this plugin contradict the contract and were not registered: ${refused.join("; ")}`);
    }
    const outcome = cliStatusOutcome(id, plugin.manifest.version, actions, options.state?.());
    // An envelope that is no success already says why (a secret in the state); the status rules are asked only of a success.
    const env = cliOkEnvelope(command, outcome);
    const wrong = env.ok ? validateCliStatus(env) : [];
    if (wrong.length > 0) throw new CliActionError("failed", `the status of this plugin contradicts the contract: ${wrong.join("; ")}`);
    return outcome;
  });
  if (refused.length === 0) {
    for (const action of actions) {
      bind(action, (check, command, previewOnly) => {
        const target = resolveCliTarget(plugin.app, check.scope, action.writes);
        const call: CliCall = { app: plugin.app, command, target, values: check.values, flags: check.flags, format: check.format };
        if (!action.writes) return action.run(call);
        if (check.dryRun) return action.preview(call);
        if (cliGuard(action, check.confirmed) === null) return action.run(call);
        previewOnly();
        return guarded(command, action, call);
      });
    }
  }
  if (defects.length > 0) console.error(`[${id}] CLI: ${defects.join("; ")}`);
  return { available: true, commands, defects };
}

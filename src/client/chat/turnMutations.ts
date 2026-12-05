/**
 * Files one Turn wrote, read from the Turn's own tool rows.
 *
 * A closing answer already carries every tool call that produced it, so the
 * card under it can name its files without another Host round trip: a
 * `tool-call` row keeps the raw arguments the model produced, and the paths in
 * them are the ones the file tool then mutated. The Session records these
 * mutations too, but only per Session — the transcript is what still knows
 * which Turn a path belongs to.
 *
 * The Kind here is what the call itself proves: a patch says whether it adds,
 * updates, or deletes, and an editor command says the same. `write` only names
 * a target, so it leaves the Kind to the Host's mutation record, which knows
 * whether the file existed. The decoration store stays the authority for both
 * the Kind and the line deltas for exactly that reason.
 */
import type { FileChangeKind } from '../store.ts'

/** How one Turn's tool call touched a file. */
export type TurnChangeKind = FileChangeKind

/** One path a Turn's tool call targeted. */
export interface TurnChange {
  /** Path as the model spelled it: workspace-relative, or absolute. */
  readonly path: string
  /** Kind the call itself proves; absent when it only names a write target. */
  readonly kind?: TurnChangeKind
}

/** Field separating the Kind from the path in a Turn's signature. */
const FIELD = '\u0000'

/** Field separating two files in a Turn's signature. */
const ROW = '\n'

/** Patch headers that name files, as `apply_patch` spells them. */
const PATCH_ADD = '*** Add File: '
const PATCH_UPDATE = '*** Update File: '
const PATCH_DELETE = '*** Delete File: '
const PATCH_MOVE = '*** Move to: '

/** Narrow parsed JSON to an argument object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A non-blank path, keeping the exact spelling the tool was given. */
function pathOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

/**
 * Files one tool call names, with the Kind its arguments prove.
 * @param name - wire tool name of the call.
 * @param argsRaw - the JSON arguments the model produced.
 * @returns the targets in the order the arguments name them; empty for a call
 * that mutates nothing (a read, a failed parse, an unsupported tool).
 */
export function mutationTargets(name: string, argsRaw: string): readonly TurnChange[] {
  let args: unknown
  try {
    args = JSON.parse(argsRaw) as unknown
  } catch (_malformed) {
    return []
  }
  if (!isRecord(args)) return []
  switch (name) {
    case 'write': {
      // A complete write replaces the whole file; whether the file existed is
      // the Host's record to say, not the arguments'.
      const path = pathOf(args.file_path)
      return path === undefined || typeof args.content !== 'string' ? [] : [{ path }]
    }
    case 'edit': {
      const path = pathOf(args.file_path)
      const before = args.old_string
      const after = args.new_string
      // A no-op replacement edits nothing, so it is not a changed file.
      return path !== undefined
        && typeof before === 'string' && before !== ''
        && typeof after === 'string' && before !== after
        ? [{ path, kind: 'modified' }]
        : []
    }
    case 'str_replace_editor': {
      const path = pathOf(args.path)
      if (path === undefined) return []
      switch (args.command) {
        case 'create':
          return typeof args.file_text === 'string' ? [{ path, kind: 'added' }] : []
        case 'str_replace':
          return typeof args.old_str === 'string' && args.old_str !== ''
            && (args.new_str === undefined || typeof args.new_str === 'string')
            ? [{ path, kind: 'modified' }]
            : []
        case 'insert':
          return typeof args.new_str === 'string' ? [{ path, kind: 'modified' }] : []
        default:
          return []
      }
    }
    case 'apply_patch':
      return typeof args.input === 'string' ? patchTargets(args.input) : []
    default:
      return []
  }
}

/**
 * Files one patch names, read from its headers.
 *
 * Hunk bodies never start with `***`, so a header at the start of a line is
 * unambiguous. A move leaves the source path behind and creates the target, so
 * the pair is reported as a deletion plus an addition rather than one row that
 * would have to name two paths.
 * @param input - complete patch text.
 * @returns targets in patch order.
 */
export function patchTargets(input: string): readonly TurnChange[] {
  const targets: TurnChange[] = []
  for (const raw of input.split('\n')) {
    const line = raw.trimEnd()
    if (line.startsWith(PATCH_ADD)) {
      const path = pathOf(line.slice(PATCH_ADD.length))
      if (path !== undefined) targets.push({ path, kind: 'added' })
      continue
    }
    if (line.startsWith(PATCH_UPDATE)) {
      const path = pathOf(line.slice(PATCH_UPDATE.length))
      if (path !== undefined) targets.push({ path, kind: 'modified' })
      continue
    }
    if (line.startsWith(PATCH_DELETE)) {
      const path = pathOf(line.slice(PATCH_DELETE.length))
      if (path !== undefined) targets.push({ path, kind: 'deleted' })
      continue
    }
    if (line.startsWith(PATCH_MOVE)) {
      const path = pathOf(line.slice(PATCH_MOVE.length))
      if (path === undefined) continue
      const source = targets.at(-1)
      if (source?.kind === 'modified') targets[targets.length - 1] = { path: source.path, kind: 'deleted' }
      targets.push({ path, kind: 'added' })
    }
  }
  return targets
}

/** One row of a Chat transcript, as this module reads it. */
export interface ChatNodeLike {
  readonly kind?: string
  readonly data?: unknown
}

/** The slice of a Chat snapshot that lists one Turn's rows. */
export interface ChatSnapshotLike {
  readonly locations?: { getTurn(turn: number): readonly string[] } | undefined
  readonly nodes?: { get(key: string): ChatNodeLike | undefined } | undefined
}

/** A settled or running tool row's root call, as this module reads it. */
interface ToolRootLike {
  readonly name?: unknown
  readonly argsRaw?: unknown
  readonly call?: unknown
  readonly isError?: unknown
  readonly meta?: unknown
}

/**
 * Kind of change a settled tool result itself recorded.
 *
 * `write` reports whether its outcome was a create or an update, which is the
 * one fact its arguments cannot carry. It keeps the card correct after the Host
 * record stops listing the path — accepting a change clears the decoration —
 * and in a composition without that record at all.
 * @param name - wire tool name.
 * @param meta - presentation metadata of the settled result.
 * @returns the Kind, or undefined when the result recorded none.
 */
function resultKind(name: string, meta: unknown): TurnChangeKind | undefined {
  if (name !== 'write' || !isRecord(meta)) return undefined
  switch (meta.operation) {
    case 'create':
      return 'added'
    case 'update':
      return 'modified'
    default:
      return undefined
  }
}

/** The root call of one tool row, or undefined for another row kind. */
function toolRootOf(data: unknown): ToolRootLike | undefined {
  if (!isRecord(data)) return undefined
  const root = data.root
  return isRecord(root) ? root : undefined
}

/** Wire name of one tool root, from the result or the call it pairs with. */
function toolNameOf(root: ToolRootLike): string {
  if (typeof root.name === 'string' && root.name !== '') return root.name
  const call = root.call
  return isRecord(call) && typeof call.name === 'string' ? call.name : ''
}

/** Raw arguments of one tool root, from the call or the result's paired copy. */
function toolArgsOf(root: ToolRootLike): string | undefined {
  if (typeof root.argsRaw === 'string' && root.argsRaw !== '') return root.argsRaw
  const call = root.call
  return isRecord(call) && typeof call.argsRaw === 'string' && call.argsRaw !== '' ? call.argsRaw : undefined
}

/**
 * Signature of the files one Turn wrote.
 *
 * The selector shape is deliberate: `useChat` compares selections with
 * `Object.is`, so the reader returns a string that only changes when the set of
 * targets does. A failed call contributes nothing — a rejected write must not
 * leave a row behind — and a path appears once, in first-seen order, so a file
 * written and then edited in the same Turn is one row.
 * @param snapshot - current Chat snapshot.
 * @param turn - Turn whose rows are read.
 * @returns one `kind\u0000path` line per target; empty when the Turn wrote nothing.
 */
export function turnChangeSignature(snapshot: ChatSnapshotLike, turn: number): string {
  const keys = snapshot.locations?.getTurn(turn) ?? []
  const targets = new Map<string, TurnChange>()
  for (const key of keys) {
    const node = snapshot.nodes?.get(key)
    if (node?.kind !== 'tool-call') continue
    const root = toolRootOf(node.data)
    if (root === undefined || root.isError === true) continue
    const argsRaw = toolArgsOf(root)
    if (argsRaw === undefined) continue
    const name = toolNameOf(root)
    const settled = resultKind(name, root.meta)
    for (const target of mutationTargets(name, argsRaw)) {
      if (targets.has(target.path)) continue
      targets.set(target.path, target.kind === undefined && settled !== undefined
        ? { path: target.path, kind: settled }
        : target)
    }
  }
  return [...targets.values()].map(target => `${target.kind ?? ''}${FIELD}${target.path}`).join(ROW)
}

/**
 * Read a signature back into its files.
 * @param signature - value produced by {@link turnChangeSignature}.
 * @returns the targets in the same order.
 */
export function parseTurnChanges(signature: string): readonly TurnChange[] {
  if (signature === '') return []
  const out: TurnChange[] = []
  for (const row of signature.split(ROW)) {
    const split = row.indexOf(FIELD)
    if (split < 0) continue
    const path = row.slice(split + FIELD.length)
    if (path === '') continue
    const kind = row.slice(0, split)
    out.push(kind === 'added' || kind === 'modified' || kind === 'deleted' ? { path, kind } : { path })
  }
  return out
}

/**
 * Workspace-relative form of one path the model wrote.
 *
 * Tool arguments name files the way the agent sees them: relative to the
 * Session directory, which is the workspace root, or absolute. The editor and
 * the decoration store key everything by the relative form, so an absolute path
 * inside the root is shortened and one outside it is left as it is (the card
 * still names it, and opening it reports that it is out of reach).
 * @param path - path as the tool argument spelled it.
 * @param root - absolute workspace root, empty while it is still resolving.
 * @returns the `/`-separated relative path, or the original when it stays outside.
 */
export function workspaceRelative(path: string, root: string): string {
  let candidate = path.trim().replace(/\\/g, '/')
  const base = root.replace(/\\/g, '/').replace(/\/+$/, '')
  if (base !== '' && candidate.startsWith(`${base}/`)) candidate = candidate.slice(base.length + 1)
  candidate = candidate.replace(/^\.\//, '')
  return candidate
}

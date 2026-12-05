/**
 * Structural contracts for the dsh client. They are intentionally local: a
 * tree-out plugin cannot import another plugin's runtime values, and keeping
 * these shapes here means the bundle never depends on a workspace build.
 */
import type { ReactNode } from 'react'

/** Result wrapper every dsh Remote answers with. */
export type RemoteResult<T> =
  | { readonly ok: true, readonly value: T }
  | { readonly ok: false, readonly error: { readonly code: string, readonly message: string } }

/** One workspace file page as `workspaceFiles.read` returns it. */
export interface WorkspaceFileText {
  readonly absolutePath: string
  readonly version: string
  readonly offset: number
  readonly text: string
  readonly lines: number
  readonly eof: boolean
  readonly bytes?: number
}

/** One directory listing as `workspaceFiles.list` returns it. */
export interface WorkspaceDirectoryListing {
  readonly path: string
  readonly entries: readonly DirectoryEntry[]
  readonly truncated: boolean
}

/** What a listed entry resolves to. */
export type WorkspaceEntryType = 'file' | 'directory' | 'other'

/**
 * One listed child, exactly as `workspaceFiles.list` reports it.
 *
 * The field is `type`; `kind` is accepted for older Hosts that spelled it
 * differently, and {@link entryType} reads whichever is present.
 */
export interface DirectoryEntry {
  readonly name: string
  readonly type?: WorkspaceEntryType | undefined
  readonly kind?: WorkspaceEntryType | undefined
  readonly size?: number
}

/**
 * Read one entry's resolved type.
 * @param entry - listed child, either spelling.
 * @returns the type, defaulting to `file` when a Host sent neither field.
 */
export function entryType(entry: DirectoryEntry): WorkspaceEntryType {
  return entry.type ?? entry.kind ?? 'file'
}

/** One item of a reconnecting Remote stream. */
export interface RemoteStreamItem<T> {
  readonly value: T
  accept(): void
}

/** The reconnecting stream handle `ctx.remote.$stream` returns. */
export interface RemoteStream<T> extends AsyncIterable<RemoteStreamItem<T>> {
  dispose(): Promise<void>
}

/** One frame of a workspace file watch. */
export type WorkspaceWatchFrame =
  | { readonly kind: 'ready' }
  | { readonly kind: 'change', readonly change: { readonly absolutePath: string, readonly version?: string, readonly absent?: true } }

/** Terminal environment limits reported by the Host. */
export interface TerminalEnvironment {
  readonly maxCols: number
  readonly maxRows: number
  readonly maxInputBytes: number
}

/** One shell offered for a new terminal. */
export interface TerminalShell {
  readonly path: string
  readonly name: string
}

/** Host terminal metadata. */
export interface WebTerminalInfo {
  readonly id: string
  readonly title: string
  readonly cols: number
  readonly rows: number
  readonly running?: boolean
}

/** Frames a terminal attachment delivers. */
export type TerminalFrame =
  | { readonly type: 'snapshot', readonly sequence: number, readonly screen: string, readonly info: WebTerminalInfo, readonly writable: boolean }
  | { readonly type: 'output', readonly sequence: number, readonly data: string }
  | { readonly type: 'state', readonly info: WebTerminalInfo, readonly writable: boolean }
  | { readonly type: 'ack', readonly sequence: number, readonly refusal?: string }

/** Commands a terminal attachment accepts. */
export type TerminalInput =
  | { readonly type: 'write', readonly sequence: number, readonly data: string, readonly typed?: boolean }
  | { readonly type: 'resize', readonly sequence: number, readonly cols: number, readonly rows: number }

/** Duplex handle returned by `remote.terminal.attach`. */
export interface TerminalHandle extends AsyncIterable<TerminalFrame> {
  send(item: TerminalInput): void
  end(): void
  dispose(): Promise<void>
}

/** The terminal Remote namespace as this plugin calls it. */
export interface TerminalRemote {
  environment(sessionId: string, signal?: AbortSignal): Promise<RemoteResult<TerminalEnvironment>>
  shells(sessionId: string, signal?: AbortSignal): Promise<RemoteResult<TerminalShell[]>>
  create(
    sessionId: string,
    request: { id: string, shellPath?: string, cols: number, rows: number },
    signal?: AbortSignal,
  ): Promise<RemoteResult<WebTerminalInfo>>
  attach(sessionId: string, id: string, signal?: AbortSignal): TerminalHandle
  close(sessionId: string, id: string, signal?: AbortSignal): Promise<RemoteResult<unknown>>
}

/** Session Remote slice answering native desktop path gestures. */
export interface SessionPathRemote {
  /** Whether the Host can hand a workspace path to a native desktop. */
  canOpenWorkspacePath(): Promise<RemoteResult<boolean>>
  /** Open one Host path in its default application, or reveal it in the file manager. */
  openWorkspacePath(request: {
    readonly path: string
    readonly action?: 'reveal'
    readonly application?: string
  }): Promise<RemoteResult<unknown>>
}

/** The Remote face this plugin reads. */
export interface CoderRemote {
  readonly workspaceFiles: {
    read(
      sessionId: string,
      path: string,
      range?: { offset?: number, limit?: number },
      signal?: AbortSignal,
    ): Promise<RemoteResult<WorkspaceFileText>>
    list(sessionId: string, path: string, signal?: AbortSignal): Promise<RemoteResult<WorkspaceDirectoryListing>>
    changes(sessionId: string, path: string, signal?: AbortSignal): AsyncIterable<WorkspaceWatchFrame>
  }
  readonly terminal: TerminalRemote
  /**
   * Native open/reveal face. Absent when the composition does not mount the
   * session-controller Remote, which is why every caller treats it as optional.
   */
  readonly session?: SessionPathRemote
  $stream<T>(options: {
    name: string
    open(signal: AbortSignal): AsyncIterable<T>
    ended(): Error
    carrierFailed?(): void
  }): RemoteStream<T>
}

/** One Session row as the list store publishes it. */
export interface SessionSummaryLike {
  readonly id: string
  readonly cwd?: string
  readonly blank?: boolean
  readonly displayTitle?: string
  readonly retainedBy?: Readonly<Record<string, number>>
  readonly projectionValues?: { readonly workingDirectory?: string }
  /** Last activity in epoch milliseconds; the history list orders by it. */
  readonly updatedAt?: number
  /** A child conversation the history list leaves out. */
  readonly origin?: string
  readonly parentId?: string
  readonly running?: boolean
}

/** List store snapshot. */
export interface SessionListLike {
  readonly ids: readonly string[]
  readonly byId: Readonly<Record<string, SessionSummaryLike>>
}

/** Minimal observable source. */
export interface Source<T> {
  getSnapshot(): T
  subscribe(listener: () => void): () => void
}

/** An owned reference the scope provider accepts as its `session` target. */
export interface SessionReferenceLike {
  readonly sessionId: string
  release(): void
}

/** One editor selection or explorer folder handed to the conversation composer. */
export interface ChatFragment {
  /** Workspace-relative path of the file (or folder) the text came from. */
  readonly path: string
  readonly startLine: number
  readonly endLine: number
  readonly text: string
  /**
   * `directory` when the fragment stands for a whole folder listing rather
   * than a range of one file; the line range is then meaningless.
   */
  readonly kind?: 'directory' | undefined
  /**
   * `reference` when the composer should receive only the path as an `@`
   * chip (a whole file or folder); absent for an editor selection whose code
   * travels with the message.
   */
  readonly mode?: 'reference' | undefined
}

/** Composer quote display the host renders as a reference chip. */
export interface QuoteSummaryLike {
  readonly label: string
  readonly title: string
  readonly detail?: string | undefined
  readonly body: string
}

/** One structured `@path` chip the composer inserts as an inline reference. */
export interface ComposerReferenceLike {
  readonly source: string
  /** Mention text the prompt carries, e.g. `@src/main.ts` or `@"dir with space/"`. */
  readonly ref: string
  /** Short chip text: the file or folder name. */
  readonly label: string
  readonly appearance?: 'session' | 'file' | 'folder' | undefined
  /** Text form of the same mention, kept in draft coordinates. */
  readonly clipboardText: string
}

/** Per-Session compose face; only the fragment path of it is used here. */
export interface SessionInputLike {
  insertQuote(text: string, summary?: QuoteSummaryLike): boolean
  focus(): void
  /** Insert structured `@path` chips; absent on older clients. */
  addReferences?(references: readonly ComposerReferenceLike[]): boolean
  /** Whether {@link addReferences} can edit the draft right now. */
  canInsertReferences?(): boolean
  /**
   * Replace the whole draft with plain text. Present since 0.2.2, which has no
   * chip insertion: the only way to hand a mention to an older composer.
   */
  setDraft?(text: string): void
  /** Composer state, read before {@link setDraft} to refuse a losing replace. */
  state?: Source<InputStateLike>
  /** Surface a notice on the composer; absent when the client has no such face. */
  notify?(level: 'info' | 'error', text: string): void
}

/** The composer fields a draft replacement has to respect. */
export interface InputStateLike {
  /** Clipboard projection of the draft; the mention appends to it. */
  readonly draft: string
  /** Submit plane; only a plain composer accepts a draft replacement. */
  readonly phase?: 'plain' | 'adjudicating' | 'claimed' | 'submitting' | 'sending'
}

/** Conversation service as reached from one Session scope. */
export interface ConversationServiceLike {
  readonly input: { for(actx: unknown): SessionInputLike }
}

/**
 * Session service slice used by the workbench. The catalog identifies the
 * current Session; an owned reference is what the scope provider binds to,
 * and both shapes are identical across 0.2.2 and 0.2.3.
 */
export interface SessionsLike {
  readonly list: Source<SessionListLike>
  retain(sessionId: string, options: { source: string }): SessionReferenceLike
  /**
   * Session-scoped context, used to reach that Session's `conversation`
   * service. Older Hosts do not expose it, so callers degrade gracefully.
   */
  scope?(sessionId: string): { get(key: string): unknown } | undefined
}

/** Standard props every session-scoped slot registration receives. */
export interface SlotStandardProps {
  readonly sessionId?: string
  readonly SessionProvider?: (props: {
    session?: unknown
    empty?: () => ReactNode
    children: ReactNode
  }) => ReactNode
  readonly renderSlot?: (key: string, owner?: object, opts?: object) => ReactNode
  readonly renderFactorySlot?: (name: string, props: object, opts?: object) => ReactNode
  readonly useSession?: <T>(select: (snapshot: SessionSnapshotLike) => T) => T
  readonly useSessions?: <T>(select: (state: SessionListLike) => T) => T
  readonly useConversation?: <T>(select: (value: ConversationLike) => T) => T
}

/** The Session snapshot slice the embedded conversation phase reads. */
export interface SessionSnapshotLike {
  readonly blank?: boolean
  readonly awaitingFirstTurn?: boolean
  readonly running?: boolean
  readonly promptAttempted?: boolean
  readonly openState?: 'loading' | 'open' | 'error'
}

/** The Conversation snapshot slice the embedded conversation phase reads. */
export interface ConversationLike {
  readonly activeTargets: ReadonlySet<string>
}

/** A handle the client plugin provides to its own components. */
export interface CoderServices {
  readonly remote: CoderRemote
  readonly sessions: SessionsLike
  /**
   * Coder-private settings (MCP / skills / rules). Typed at the call site in
   * `settings/api.ts`; kept optional here so older compositions that only
   * mount the editor still satisfy this contract.
   */
  readonly settings?: unknown
  openWorkspace(workspaceId: string, adopt: (sessionId: string) => void): void
  /** Return the main column to the Conversation. */
  openConversation(): void
  /** Show the workbench in the main column. */
  openCodeMode(): void
  /** Toggle the shell's left sidebar through the layout service. */
  toggleSidebar(): void
  /**
   * Hand an editor selection to the Session's conversation composer.
   * Absent when the Host exposes no Session scope to reach it.
   * @returns whether the composer accepted the fragment.
   */
  addToChat?(sessionId: string, fragment: ChatFragment): boolean
  /**
   * Whether the Host can hand workspace paths to its native desktop.
   * Absent, or false, when there is no desktop opener behind the Session.
   */
  canReveal?(): Promise<boolean>
  /**
   * Reveal one absolute Host path in the OS file manager.
   * @returns whether the Host accepted the gesture.
   */
  reveal?(path: string): Promise<boolean>
  /**
   * Make transcript file links land in this workbench instead of the right
   * Sidebar, which this panel's layout does not mount. Idempotent, and a no-op
   * when the composition has no Sidebar service to observe.
   */
  installTranscriptFileBridge?(): void
  /** Chat-column navigation: new Session, switch Session, open Settings. */
  readonly chat: {
    startSession(): void
    openSession(sessionId: string): void
    openSettings(): void
  }
}

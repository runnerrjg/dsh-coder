/**
 * Browser-side data access for the workbench: listings and watches go through
 * the shipping `workspaceFiles` Remote, while reads and writes use the plugin's
 * own session-scoped HTTP channel. That Remote is read-only and reports text
 * without the file's final terminator, so the editor's own route is what keeps
 * the exact bytes and the version its writes are checked against.
 */
import type {
  ChatFragment,
  CoderRemote,
  CoderServices,
  DirectoryEntry,
  RemoteResult,
  SessionsLike,
  WorkspaceWatchFrame,
} from './types.ts'
import type { ChatNavigation } from './panel/chatNavigation.ts'

/** Host route the plugin registers for writes and metadata. */
const ROUTE = '/dsh-coder/api'

/** A failure the UI can branch on. */
export class CoderError extends Error {
  override readonly name = 'CoderError'

  /**
   * @param code - stable branch key from the Host or the Remote.
   * @param message - human-readable detail.
   */
  constructor(readonly code: string, message: string) {
    super(message)
  }
}

/** Unwrap a Remote result or throw its coded failure. */
function valueOf<T>(result: RemoteResult<T>): T {
  if (result.ok) return result.value
  throw new CoderError(result.error.code, result.error.message)
}

/** Shape of one Host file API answer. */
interface HostEnvelope<T> {
  readonly ok: boolean
  readonly value?: T
  readonly code?: string
  readonly message?: string
}

/** Call the plugin's Host route. */
async function callHost<T>(payload: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const response = await fetch(ROUTE, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    credentials: 'same-origin',
    ...signal === undefined ? {} : { signal },
  })
  const body = await response.json() as HostEnvelope<T>
  if (!response.ok || body.ok !== true) {
    throw new CoderError(body.code ?? 'transport', body.message ?? `Request failed with ${response.status}`)
  }
  return body.value as T
}

/** One file loaded into the editor. */
export interface LoadedFile {
  readonly path: string
  readonly text: string
  readonly version: string
}

/** One image the preview can paint without a Monaco model. */
export interface LoadedMedia {
  readonly mime: string
  /** `data:` URL the `<img>` element points at. */
  readonly dataUrl: string
  readonly bytes: number
}

/** File operations the workbench components share. */
export interface FileClient {
  root(sessionId: string): Promise<string>
  /** Absolute Host path of one workspace-relative path; `.` is the root. */
  absolute(sessionId: string, path: string): Promise<string>
  read(sessionId: string, path: string, signal?: AbortSignal): Promise<LoadedFile>
  /** Image bytes as a data URL; rejects anything the Host cannot render. */
  media(sessionId: string, path: string, signal?: AbortSignal): Promise<LoadedMedia>
  list(sessionId: string, path: string, signal?: AbortSignal): Promise<{ path: string, entries: readonly DirectoryEntry[] }>
  write(sessionId: string, path: string, text: string, expectedVersion?: string): Promise<{ version: string }>
  mkdir(sessionId: string, path: string): Promise<void>
  remove(sessionId: string, path: string): Promise<void>
  rename(sessionId: string, src: string, dst: string): Promise<void>
  copy(sessionId: string, src: string, dst: string): Promise<void>
  watch(sessionId: string, path: string, onChange: (frame: WorkspaceWatchFrame) => void): () => void
}

/** Build the file client over the Remote face and the Host route. */
export function createFileClient(remote: CoderRemote): FileClient {
  return {
    async root(sessionId) {
      const value = await callHost<{ sessionId: string, root: string }>({ op: 'root', sessionId })
      return value.root
    },
    async absolute(sessionId, path) {
      const value = await callHost<{ sessionId: string, root: string }>({ op: 'root', sessionId })
      const base = value.root.replace(/[\\/]+$/, '')
      return path === '' || path === '.' ? base : `${base}/${path}`
    },
    async read(sessionId, path, signal) {
      // The Host route returns the file's exact bytes plus the hash its write
      // route checks. The Remote read reports lines joined without the final
      // terminator and a different freshness token, so saving what it returned
      // would drop a trailing newline and fail the version check.
      const value = await callHost<{ absolutePath: string, text: string, version: string }>(
        { op: 'read', sessionId, path },
        signal,
      )
      return { path: value.absolutePath, text: value.text, version: value.version }
    },
    async media(sessionId, path, signal) {
      const value = await callHost<{ mime: string, base64: string, bytes: number }>(
        { op: 'media', sessionId, path },
        signal,
      )
      return { mime: value.mime, dataUrl: `data:${value.mime};base64,${value.base64}`, bytes: value.bytes }
    },
    async list(sessionId, path, signal) {
      const listing = valueOf(await remote.workspaceFiles.list(sessionId, path, signal))
      return { path: listing.path, entries: listing.entries }
    },
    write(sessionId, path, text, expectedVersion) {
      return callHost<{ version: string }>({ op: 'write', sessionId, path, text, ...expectedVersion === undefined ? {} : { expectedVersion } })
    },
    async mkdir(sessionId, path) {
      await callHost({ op: 'mkdir', sessionId, path })
    },
    async remove(sessionId, path) {
      await callHost({ op: 'remove', sessionId, path })
    },
    async rename(sessionId, src, dst) {
      await callHost({ op: 'rename', sessionId, src, dst })
    },
    async copy(sessionId, src, dst) {
      await callHost({ op: 'copy', sessionId, src, dst })
    },
    watch(sessionId, path, onChange) {
      const stream = remote.$stream<WorkspaceWatchFrame>({
        name: `dsh-coder watch ${path}`,
        open: signal => remote.workspaceFiles.changes(sessionId, path, signal),
        ended: () => new CoderError('watch-ended', `Watching ${path} ended`),
      })
      let closed = false
      void (async () => {
        try {
          for await (const item of stream) {
            if (item.value.kind === 'ready') item.accept()
            else onChange(item.value)
          }
        } catch (error) {
          if (!closed) console.error('[dsh-coder] file watch stopped:', error)
        }
      })()
      return () => {
        if (closed) return
        closed = true
        void stream.dispose()
      }
    },
  }
}

/** Assemble the service handle the components consume. */
export function createServices(
  remote: CoderRemote,
  sessions: SessionsLike,
  openWorkspace: (workspaceId: string, adopt: (sessionId: string) => void) => void,
  openConversation: () => void,
  openCodeMode: () => void,
  toggleSidebar: () => void,
  addToChat: (sessionId: string, fragment: ChatFragment) => boolean,
  installTranscriptFileBridge: () => void,
  chat: ChatNavigation,
): CoderServices & { readonly files: FileClient } {
  const files = createFileClient(remote)
  const paths = remote.session
  return {
    remote,
    sessions,
    openWorkspace,
    openConversation,
    openCodeMode,
    toggleSidebar,
    addToChat,
    installTranscriptFileBridge,
    chat,
    files,
    async canReveal() {
      if (paths === undefined) return false
      try {
        const result = await paths.canOpenWorkspacePath()
        return result.ok && result.value
      } catch (_unreachable) {
        // An unreachable Host reads as no desktop, so the entry stays hidden.
        return false
      }
    },
    async reveal(path) {
      if (paths === undefined) return false
      try {
        return (await paths.openWorkspacePath({ path, action: 'reveal' })).ok
      } catch (_unreachable) {
        return false
      }
    },
  }
}

/** The service handle plus its derived file client. */
export type CoderRuntime = ReturnType<typeof createServices>

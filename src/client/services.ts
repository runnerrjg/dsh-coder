/**
 * Browser-side data access for the workbench: reads and watches go through
 * the shipping `workspaceFiles` Remote, while writes use the plugin's own
 * session-scoped HTTP channel because that Remote is read-only.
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

/** Host route the plugin registers for writes and metadata. */
const ROUTE = '/dsh-coder/api'

/** Page size used when a file is read completely. */
const PAGE_LINES = 4000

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

/** File operations the workbench components share. */
export interface FileClient {
  root(sessionId: string): Promise<string>
  /** Absolute Host path of one workspace-relative path; `.` is the root. */
  absolute(sessionId: string, path: string): Promise<string>
  read(sessionId: string, path: string, signal?: AbortSignal): Promise<LoadedFile>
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
      const first = valueOf(await remote.workspaceFiles.read(sessionId, path, { limit: PAGE_LINES }, signal))
      if (first.eof) return { path: first.absolutePath, text: first.text, version: first.version }
      const pages: string[] = [first.text]
      let offset = first.offset + first.lines
      for (;;) {
        const next = valueOf(await remote.workspaceFiles.read(sessionId, path, { offset, limit: PAGE_LINES }, signal))
        pages.push(next.text)
        if (next.eof || next.lines === 0) break
        offset = next.offset + next.lines
      }
      return { path: first.absolutePath, text: pages.join('\n'), version: first.version }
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

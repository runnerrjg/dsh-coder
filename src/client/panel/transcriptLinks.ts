/**
 * Route the conversation's file links into the workbench.
 *
 * A Markdown file link in the transcript calls the right Sidebar's navigation
 * controller (`sidebarRight.openResource`) with the exact path its renderer
 * resolved. The workbench replaces the layout that surface belongs to, so that
 * call throws "no session surface is mounted" — which is why the panel used to
 * intercept the click in the DOM instead. That worked only while the link's own
 * `title` carried the path, and the shipped renderer drops `title` for image
 * destinations (it renders a hover preview instead), so a labeled image link
 * arrived as its label: `[原创对话 + 代码提示图标](dsh-chat/icon.svg)` opened a tab
 * named after the label instead of the picture.
 *
 * Intercepting the one service call keeps the path the renderer already had,
 * with no DOM guessing: the address it passes is
 * `dsh-resource://file/session/<sessionId>/<path>`. When no workbench is mounted
 * for that Session the call falls through to the shipped behaviour untouched.
 */
import { transcriptOpenerOf } from '../store.ts'

/** Address prefix of every file resource, as the resource model writes it. */
const FILE_PREFIX = 'dsh-resource://file/'

/** The navigation methods of the right Sidebar service this bridge observes. */
export interface ResourceNavigator {
  openResource(address: string, options?: { readonly params?: { readonly line?: number } }): void
}

/** One file, as a session-scoped resource address names it. */
export interface SessionFileTarget {
  readonly sessionId: string
  /** Absolute or workspace-relative `/`-separated path. */
  readonly path: string
}

/**
 * Read the Session and path out of a file address.
 * @param address - candidate `dsh-resource://file/…` address.
 * @returns the Session and its path, or undefined for another resource type,
 * the session-less `absolute` scope, or a malformed escape.
 */
export function sessionFileTarget(address: string): SessionFileTarget | undefined {
  if (!address.startsWith(FILE_PREFIX)) return undefined
  // Query and fragment suffixes are navigation parameters, not part of the path.
  const end = address.search(/[?#]/u)
  const parts = address.slice(FILE_PREFIX.length, end === -1 ? undefined : end).split('/')
  const [scope, id, ...segments] = parts
  if (scope !== 'session' || id === undefined || id === '' || segments.length === 0) return undefined
  try {
    return { sessionId: decodeURIComponent(id), path: segments.map(decodeURIComponent).join('/') }
  } catch (_unreachable) {
    // `decodeURIComponent` throws on a malformed escape: treat it as not a file.
    return undefined
  }
}

/** Services already carrying the bridge, so a remount never stacks wrappers. */
const patched = new WeakSet<object>()

/**
 * Send transcript file links to the mounted workbench instead of the Sidebar.
 *
 * Idempotent: the second call for the same service does nothing. Called when the
 * code-mode panel mounts, which is also when the service is guaranteed to exist.
 * @param resolve - looks the right Sidebar service up, or returns undefined when
 * the composition has none mounted.
 */
export function installTranscriptFileBridge(resolve: () => ResourceNavigator | undefined): void {
  const service = resolve()
  if (service === undefined || patched.has(service)) return
  const original = service.openResource
  if (typeof original !== 'function') return
  patched.add(service)
  service.openResource = function openResource(address: string, options?: { params?: { line?: number } }): void {
    const target = sessionFileTarget(address)
    const open = target === undefined ? undefined : transcriptOpenerOf(target.sessionId)
    if (target !== undefined && open !== undefined) {
      open(target.path)
      return
    }
    // Bound to the service we patched, not to `this`: a caller may have
    // destructured the method before invoking it.
    original.call(service, address, options)
  }
}

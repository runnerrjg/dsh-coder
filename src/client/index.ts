/**
 * dsh-coder client plugin.
 *
 * Registers one global panel (`main` key `dsh-coder`) and declares the
 * session-scoped slot that hosts the three-column workbench. The panel declares
 * that session-scoped child, which is what hands it the framework's
 * `SessionProvider` and `renderSlot` shares.
 *
 * Ways into the workbench: the Conversation header utilities while a Session
 * shows its title row, and a pinned entry in the window's top-right chrome where
 * that row cannot host it (a blank Session, or a global panel with no header).
 */
import type { ReactNode } from 'react'
import { CodeEntryButton } from './panel/CodeEntryButton.tsx'
import type { CodeEntryInjected } from './panel/CodeEntryButton.tsx'
import { CodeModePanel } from './panel/CodeModePanel.tsx'
import { CoderWorkspace } from './panel/CoderWorkspace.tsx'
import { ChangeList } from './chat/ChangeList.tsx'
import { ShellCodeEntry } from './panel/ShellCodeEntry.tsx'
import type { ShellCodeEntryInjected } from './panel/ShellCodeEntry.tsx'
import { fragmentLabel, fragmentMention, fragmentQuote, fragmentRange } from './editor/fragment.ts'
import { installTranscriptFileBridge, type ResourceNavigator } from './panel/transcriptLinks.ts'
import { createChatNavigation } from './panel/chatNavigation.ts'
import { createServices } from './services.ts'
import type { ChatFragment, CoderRemote, ConversationServiceLike, SessionsLike, Source } from './types.ts'
import { installStyles } from './ui/styles.ts'

/** Panel id: the `main` keyed slot key and the header entry's registration id. */
export const PANEL_ID = 'dsh-coder'

/** Cordis plugin name. */
export const name = 'dsh-coder'

/**
 * Client services this plugin needs. The dsh client loader reads this as a flat
 * list of service names, so the workspace navigator (optional) is looked up
 * with `ctx.get` instead of being part of the declaration.
 */
export const inject = [
  'slots',
  'layout',
  'sessions',
  'remote',
  // Namespaced Remote faces must be declared individually; `remote` alone
  // only carries the stream/host helpers.
  'remote.workspaceFiles',
  'remote.terminal',
  // Native open/reveal for the explorer's file-manager action.
  'remote.session',
]

/** The client service slices this plugin reads, kept structural on purpose. */
interface SlotRegistry {
  register(options: Record<string, unknown>, component: (props: never) => ReactNode): () => void
  // The host idiom for contributing into a known slot is a generator that
  // yields the disposers of everything it registered.
  inject(key: string, install: () => Generator<() => void, void, void>): void
}

/** Navigation face of the Workspace UI: open, start and reveal Sessions. */
interface WorkspaceNavigation {
  openWorkspace(workspaceId: string, adopt: (sessionId: string) => void): void
  startSession(): void
  openSession(sessionId: string): void
}

/** Minimal Cordis client context. */
interface ClientContext {
  readonly slots: SlotRegistry
  readonly layout: {
    selectPanel(id: string | null): void
    toggleSidebar(): void
    /** Absent on older clients; the chat header then cannot restore the panel. */
    readonly panelInfo?: Source<{ readonly activePanelId: string | null }> | undefined
  }
  readonly sessions: SessionsLike
  readonly remote: CoderRemote
  readonly uiWorkspace?: WorkspaceNavigation
  get(key: string): unknown
  effect(install: () => (() => void) | undefined, label?: string): () => void
}

/**
 * Register the workbench's slots.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  installStyles()

  // Navigation is owned by the Workspace UI, which some compositions omit, so
  // it is resolved lazily rather than declared as a required service.
  const workspaces = () => ctx.get('uiWorkspace') as WorkspaceNavigation | undefined

  // "Add to conversation" inserts a structured `@path` chip: a file glyph and
  // the file name, the way a reference looks in an IDE composer. The mention is
  // only a path — the model reads the file with its own tools — so nothing is
  // pasted into the input and the chip stays one short line.
  const addToChat = (sessionId: string, fragment: ChatFragment): boolean => {
    const scope = ctx.sessions.scope?.(sessionId)
    if (scope === undefined) return false
    const conversation = scope.get('conversation') as ConversationServiceLike | undefined
    if (conversation === undefined) return false
    const input = conversation.input.for(scope)

    const mention = fragmentMention(fragment)
    if (fragment.mode === 'reference' && mention !== undefined && input.addReferences !== undefined
      && (input.canInsertReferences?.() ?? true)) {
      const accepted = input.addReferences([{
        source: 'reference',
        ref: mention,
        label: fragmentLabel(fragment),
        appearance: fragment.kind === 'directory' ? 'folder' : 'file',
        clipboardText: mention,
      }])
      if (accepted) {
        input.focus()
        return true
      }
    }

    // Older clients have no reference chips: fall back to a quote whose chip is
    // still one short line, with the code travelling in the quote body.
    const accepted = input.insertQuote(fragmentQuote(fragment), {
      label: fragmentLabel(fragment),
      title: fragment.path,
      // Only a real selection has a line range: a folder has none, and a whole
      // path reference is spelled with a placeholder `1-1` the popover must not
      // show as a lone "1".
      ...(fragment.kind === 'directory' || fragment.mode === 'reference' ? {} : { detail: fragmentRange(fragment) }),
      body: '',
    })
    if (!accepted) return false
    input.focus()
    return true
  }

  const runtime = createServices(
    ctx.remote,
    ctx.sessions,
    (workspaceId, adopt) => { workspaces()?.openWorkspace(workspaceId, adopt) },
    () => { ctx.layout.selectPanel(null) },
    () => { ctx.layout.selectPanel(PANEL_ID) },
    () => { ctx.layout.toggleSidebar() },
    addToChat,
    // Transcript file links navigate the right Sidebar, which this panel's
    // layout does not mount; while the workbench shows they are re-aimed at its
    // editor. Resolved lazily: the service mounts after this plugin applies.
    () => { installTranscriptFileBridge(() => ctx.get('sidebarRight') as ResourceNavigator | undefined) },
    // The chat column mirrors the shipped header's new/history/settings, but it
    // lives inside the workbench: navigation must not eject the user from it.
    createChatNavigation({ panelId: PANEL_ID, sessions: ctx.sessions, layout: ctx.layout, workspace: workspaces }),
  )

  // Declaration comes first: the panel's children table claims
  // `dsh-coder.workspace`, and only then may an entry register into it.
  ctx.slots.inject('main', function* () {
    yield ctx.slots.register({
      name: 'main',
      key: PANEL_ID,
      children: { 'dsh-coder.workspace': { kind: 'single', scope: 'session' } },
      inject: () => ({ runtime }),
    }, CodeModePanel as unknown as (props: never) => ReactNode)

    // The session-scoped seat renders the workbench; the root panel opens the
    // Session scope and supplies the framework's provider around it.
    yield ctx.slots.register({
      name: 'dsh-coder.workspace',
      inject: () => ({ runtime }),
    }, CoderWorkspace as unknown as (props: never) => ReactNode)
  })

  // The entry lives in the Conversation header's utilities (top-right), not in
  // the left sidebar's panel list: the left column is collapsed while the
  // workbench shows, so a row there could never be its way back in.
  const openCodeMode = (): void => { ctx.layout.selectPanel(PANEL_ID) }
  ctx.slots.inject('conversation.session.header.utilities', function* () {
    yield ctx.slots.register({
      name: 'conversation.session.header.utilities',
      id: PANEL_ID,
      // Right of the product's own utilities, which order themselves below.
      order: 40,
      inject: (): CodeEntryInjected => ({ openCodeMode }),
    }, CodeEntryButton as unknown as (props: never) => ReactNode)
  })

  // The change list sits in the composer's dock: full-width entries directly
  // above the input. It subscribes to the layout so it only appears while the
  // code workbench is the selected panel, never in the plain conversation.
  ctx.slots.inject('conversation.input.dock', function* () {
    yield ctx.slots.register({
      name: 'conversation.input.dock',
      id: `${PANEL_ID}.changes`,
      // Between the todo strip and the queued submissions.
      order: 10,
      inject: (sessionId: string) => ({
        runtime,
        sessionId,
        activePanel: ctx.layout.panelInfo,
        panelId: PANEL_ID,
      }),
    }, ChangeList as unknown as (props: never) => ReactNode)
  })

  // A blank Session hides its title row's utilities, and global panels (plugin
  // manager, settings, …) have no Conversation header at all, so those states
  // get a chrome-level entry pinned to the window's top-right instead of the
  // Hero row. The stylesheet shows it exactly where the header copy is absent
  // and hides it again inside the workbench.
  ctx.slots.inject('shell.overlay', function* () {
    yield ctx.slots.register({
      name: 'shell.overlay',
      id: `${PANEL_ID}.shell`,
      inject: (): ShellCodeEntryInjected => ({ openCodeMode }),
    }, ShellCodeEntry as unknown as (props: never) => ReactNode)
  })
}

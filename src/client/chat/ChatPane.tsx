/**
 * Right column: the official Conversation assembled through its reusable
 * Component Factory, so streaming replies, tool cards, the composer and model
 * selection are the shipped implementation rather than a copy.
 *
 * It renders the `embedded` occurrence: the column's own frame owns the width,
 * so the Factory must not reserve the main panel's transcript inset or width
 * handles. The phase is derived here from the Session and Conversation
 * snapshots, exactly as the shipped right-sidebar chat does, so a blank Session
 * centers its Hero and a replaying one stays settled instead of flashing.
 */
import type { ReactNode } from 'react'
import type { ConversationLike, SessionListLike, SessionSnapshotLike } from '../types.ts'
import { HistoryMenu } from './HistoryMenu.tsx'
import { Icon } from '../ui/Icon.tsx'

/** Render-share the factory occurrence hands to its local view. */
interface ChatViewProps {
  readonly renderSlot?: (key: string, owner?: object, opts?: object) => ReactNode
}

/** Fixed Chat selection for an embedded occurrence. */
function ChatView(props: ChatViewProps) {
  return <>{props.renderSlot?.('conversation.session', { view: 'chat' })}</>
}

/** Presentation phase shared by every Conversation content occurrence. */
interface ChatPhase {
  readonly phase: 'settling' | 'hero' | 'active'
  readonly hero: boolean
}

/**
 * Derive the embedded occurrence's phase from the live Session state.
 * @param session - current Session snapshot, absent outside a Session scope.
 * @param conversation - current Conversation snapshot, absent before assembly.
 * @param summaryBlank - the Session list's own blank flag, the only proof that
 * a replaying Session cannot have history.
 * @returns the phase to render, matching the shipped embedded occurrence.
 */
export function embeddedPhase(
  session: SessionSnapshotLike | undefined,
  conversation: ConversationLike | undefined,
  summaryBlank: boolean | undefined,
): ChatPhase {
  if (session === undefined) return { phase: 'active', hero: false }
  const active = (conversation?.activeTargets.size ?? 0) > 0
    || (!session.blank && !session.awaitingFirstTurn)
    || session.running === true
  const shellPhase = active ? 'active' : session.promptAttempted === true ? 'engaging' : 'blank'
  // A summary-blank Session can only land on the Hero, so hiding its composer
  // would blank the column for the whole history round-trip instead.
  const settling = shellPhase === 'blank' && session.openState === 'loading' && summaryBlank !== true
  const hero = shellPhase === 'blank' && (session.openState === 'open' || summaryBlank === true)
  return { phase: settling ? 'settling' : hero ? 'hero' : 'active', hero }
}

/** Props of the Conversation seat inside the column body. */
interface ChatSeatProps {
  readonly renderFactorySlot: (name: string, props: object, opts?: object) => ReactNode
  readonly useSession: <T>(select: (snapshot: SessionSnapshotLike) => T) => T
  readonly useConversation: <T>(select: (value: ConversationLike) => T) => T
  readonly useSessions: <T>(select: (state: SessionListLike) => T) => T
  readonly sessionId?: string | undefined
  onWorkspaceSelected(workspaceId: string, adopt: (sessionId: string) => void): void
}

/** The Factory occurrence, subscribed to its own Session and Conversation. */
function ChatSeat({ renderFactorySlot, useSession, useConversation, useSessions, sessionId, onWorkspaceSelected }: ChatSeatProps) {
  const session = useSession(value => value)
  const conversation = useConversation(value => value)
  const summaryBlank = useSessions(state => sessionId === undefined ? undefined : state.byId[sessionId]?.blank)
  const { phase, hero } = embeddedPhase(session, conversation, summaryBlank)
  return (
    <>
      {renderFactorySlot(
        'conversation.content',
        { variant: 'embedded', phase, hero, onWorkspaceSelected },
        { slots: { views: ChatView } },
      )}
    </>
  )
}

/** Props of the conversation column. */
export interface ChatPaneProps {
  readonly renderFactorySlot?: ((name: string, props: object, opts?: object) => ReactNode) | undefined
  readonly sessionId?: string | undefined
  readonly useSession?: (<T>(select: (snapshot: SessionSnapshotLike) => T) => T) | undefined
  readonly useConversation?: (<T>(select: (value: ConversationLike) => T) => T) | undefined
  readonly useSessions?: (<T>(select: (state: SessionListLike) => T) => T) | undefined
  readonly title: string
  onWorkspaceSelected(workspaceId: string, adopt: (sessionId: string) => void): void
  /** Start a new Session in the current Workspace. */
  onNewSession(): void
  /** Reveal one Session picked from the history menu. */
  onOpenSession(sessionId: string): void
  /** Open the workbench's own Coder Settings dialog. */
  onOpenSettings(): void
}

/** Conversation column component. */
export function ChatPane({
  renderFactorySlot, sessionId, useSession, useConversation, useSessions, title, onWorkspaceSelected,
  onNewSession, onOpenSession, onOpenSettings,
}: ChatPaneProps) {
  const ready = renderFactorySlot !== undefined
    && useSession !== undefined
    && useConversation !== undefined
    && useSessions !== undefined

  // File links are not handled here: the conversation resolves them and calls
  // the right Sidebar, which this panel's layout does not mount. The workbench
  // re-aims that call at its own editor (see `panel/transcriptLinks.ts`), so the
  // transcript keeps its own rendering and the exact path it resolved, even for
  // image links whose label is prose rather than a path.

  return (
    <section className="dc-chat" aria-label="Agent 对话" data-dsh-coder-chat="">
      <div className="dc-chat-head">
        <Icon name="chat" />
        <span className="dc-chat-title">{title}</span>
        <span className="dc-spacer" />
        <button type="button" className="dc-iconbtn" onClick={onNewSession} title="新建会话" aria-label="新建会话">
          <Icon name="plus" />
        </button>
        {useSessions === undefined
          ? null
          : <HistoryMenu useSessions={useSessions} sessionId={sessionId} onOpen={onOpenSession} />}
        <button type="button" className="dc-iconbtn" onClick={onOpenSettings} title="Coder 设置（MCP / 技能 / 规则）" aria-label="Coder 设置">
          <Icon name="settings" />
        </button>
      </div>
      <div className="dc-chat-body">
        {ready
          ? (
            <ChatSeat
              renderFactorySlot={renderFactorySlot}
              useSession={useSession}
              useConversation={useConversation}
              useSessions={useSessions}
              sessionId={sessionId}
              onWorkspaceSelected={onWorkspaceSelected}
            />
          )
          : <div className="dc-panel-empty"><p>对话组件暂不可用。</p></div>}
      </div>
    </section>
  )
}

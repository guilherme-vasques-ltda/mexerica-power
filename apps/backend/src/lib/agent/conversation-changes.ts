// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A team's conversation changes, pushed to its members' apps so a chat on screen
// catches up at once instead of on its next poll (#3523). Lossy by design: a
// client that reconnects revalidates what it shows.
import { errorMessage, logEvent } from '@/lib/observability'
import { holdStream } from '@/mexerica/calm-shutdown/streams'
import { LISTED_ROW, LISTED_ROW_CHANGE } from '@/mexerica/chat-relist/listed-row'
import { REQUEST_LIST_CHANGE } from '@/mexerica/entity-ref-changes'

import { ACCESS_PROJECTION, generalAccessOf, isBot, isParticipant } from './db/access'
import { agentConversations } from './db/shared'
import { CHANGE_WAIT_MS, teamChangeWatcher } from './team-change-watcher'

import type { AgentConversation } from './db/shared'
import type { ListedRow } from '@/mexerica/chat-relist/listed-row'
import type { ChangeStreamDocument } from 'mongodb'

/** What decides who hears of a change, read from the conversation as it is now. */
export type ChangedConversation = Pick<
  AgentConversation,
  'sessionId' | 'teamId' | 'userId' | 'generalAccess' | 'kind' | 'participantIds' | 'avatar'
> & {
  transcriptUpdatedAt?: Date
  groupPhotoChanged?: true
  runtimeMoved?: true
  listedRow?: ListedRow
}

/** What a viewer hears: which conversation changed, never what it says. */
export type ConversationChange = {
  sessionId: string
  revision: string
  groupPhotoChanged?: true
  /** It runs somewhere else now, which its details and its model show. */
  runtimeMoved?: true
  listedRow?: ListedRow
}

/** A member's membership is checked again at least this often, so a removed member stops hearing. */
export const MEMBERSHIP_RECHECK_MS = 30_000

/**
 * Whether `viewerId`, a member of `teamId`, may hear that the conversation changed: the
 * same rule as reading it (readsConversation), from its grants at the time of the change.
 */
export function seesChange(conversation: ChangedConversation, teamId: string, viewerId: string) {
  if (conversation.teamId !== teamId) return false

  if (conversation.userId === viewerId) return true

  return (
    !isBot(conversation) &&
    (isParticipant(conversation, viewerId) || generalAccessOf(conversation) !== 'none')
  )
}

// A member's name and face, which every chat it is in shows (channelMembers).
const SHOWN_IN_CHATS = ['title', 'avatar', 'avatarBackground']
// What a chat on screen shows: its messages, title, members and faces (channelRevision).
const WATCHED = [
  'transcriptUpdatedAt',
  'messageCount',
  'agentSessionIds',
  'faces',
  'timelineEvents',
  ...SHOWN_IN_CHATS,
]
const GRANTS = ['sessionId', 'transcriptUpdatedAt', ...Object.keys(ACCESS_PROJECTION)]

type Listener = (conversation: ChangedConversation) => void

// Everyone in a chat lists it again at the same moment, and polls in step from then on. A larger
// one is left to each app's own poll, so what one post costs does not grow with the team.
const SMALL_CHAT = 10

export const isSmall = ({ participantIds = [] }: Pick<AgentConversation, 'participantIds'>) =>
  participantIds.length < SMALL_CHAT

/** The chats that have `member` in them, each with its own grants. */
const chatsWith = (member: ChangedConversation) =>
  agentConversations()
    .find({ teamId: member.teamId, kind: 'channel', agentSessionIds: member.sessionId })
    .project<ChangedConversation>(Object.fromEntries(GRANTS.map((field) => [field, 1])))
    .toArray()

/**
 * Publishes one change: the conversation that changed and, when its name or face did, every chat
 * it is in, so a member who reads a chat but not the Bot in it still sees the rename (#3933).
 */
export function relay(
  event: ChangeStreamDocument<AgentConversation>,
  publish: Listener,
  chatsOf: (member: ChangedConversation) => Promise<ChangedConversation[]> = chatsWith,
) {
  const conversation = 'fullDocument' in event ? event.fullDocument : undefined

  if (!conversation?.teamId) return
  const updated = 'updateDescription' in event ? event.updateDescription.updatedFields : undefined

  const removed = 'updateDescription' in event ? event.updateDescription.removedFields : undefined
  const groupPhotoChanged = 'groupPhoto' in (updated ?? {}) || removed?.includes('groupPhoto')

  const listedRow = 'listedRow' in event ? (event.listedRow as ListedRow | null) : undefined

  publish({
    ...conversation,
    ...(groupPhotoChanged && { groupPhotoChanged: true }),
    ...('runtimeMigration' in (updated ?? {}) && { runtimeMoved: true }),
    ...(listedRow && { listedRow }),
  })
  if (!SHOWN_IN_CHATS.some((field) => updated && field in updated)) return
  void chatsOf(conversation).then(
    (chats) => {
      for (const chat of chats) publish(listedRow ? { ...chat, listedRow } : chat)
    },
    (error: unknown) => {
      logEvent('warn', 'agent.conversation_changes.chats_failed', { error: errorMessage(error) })
    },
  )
}

/** Hears every change to a team's conversations; one change stream serves every listener. */
export const onConversationChange = teamChangeWatcher<AgentConversation, ChangedConversation>(
  () =>
    agentConversations().watch(
      [
        {
          $match: {
            $or: [
              { operationType: 'insert' },
              { 'updateDescription.updatedFields.groupPhoto': { $exists: true } },
              { 'updateDescription.removedFields': 'groupPhoto' },
              { 'updateDescription.updatedFields.runtimeMigration': { $exists: true } },
              REQUEST_LIST_CHANGE,
              LISTED_ROW_CHANGE,
              ...WATCHED.map((field) => ({
                [`updateDescription.updatedFields.${field}`]: { $exists: true },
              })),
            ],
          },
        },
        {
          $project: Object.fromEntries([
            ['updateDescription.updatedFields.groupPhoto', 1],
            ['updateDescription.updatedFields.runtimeMigration.movedAt', 1],
            ['updateDescription.removedFields', 1],
            ['listedRow', LISTED_ROW],
            ...GRANTS.map((field) => [`fullDocument.${field}`, 1] as const),
            ...SHOWN_IN_CHATS.map(
              (field) => [`updateDescription.updatedFields.${field}`, 1] as const,
            ),
          ]),
        },
      ],
      { fullDocument: 'updateLookup', maxAwaitTimeMS: CHANGE_WAIT_MS },
    ),
  'agent.conversation_changes',
  (event, publishToTeam) => {
    const publish = 'fullDocument' in event && publishToTeam(event.fullDocument?.teamId ?? '')

    if (publish) relay(event, publish)
  },
)

type SubscribeIds = (teamId: string, listener: (id: string) => void) => () => void

type StreamDeps = {
  teamId: string
  viewerId: string
  subscribe?: (teamId: string, listener: Listener) => () => void
  subscribeBoards?: SubscribeIds
  subscribeBoardFolders?: SubscribeIds
  isMember: () => Promise<boolean>
  /** Mexerica (MEP-1574): asked at each change, since a chat may come into a reserved Bot's boundary. */
  mayHear?: (sessionId: string) => Promise<boolean>
  heartbeatMs: number
  now?: () => number
}

/**
 * The SSE body for one member: a `data:` line per change they may read, a comment as a
 * heartbeat. It ends once they are no longer a member, checked at least every 30 s.
 */
export function conversationChangesBody({
  teamId,
  viewerId,
  subscribe,
  subscribeBoards,
  subscribeBoardFolders,
  isMember,
  mayHear,
  heartbeatMs,
  now = Date.now,
}: StreamDeps): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  let unsubscribe: (() => void) | undefined
  let unsubscribeBoards: (() => void) | undefined
  let unsubscribeBoardFolders: (() => void) | undefined
  let pendingMembership: Promise<boolean> | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  let closed = false
  let release: (() => void) | undefined
  let checkedAt = now()

  const stop = () => {
    closed = true
    unsubscribe?.()
    unsubscribeBoards?.()
    unsubscribeBoardFolders?.()
    clearInterval(timer)
    release?.()
  }

  return new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (text: string) => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(text))
        } catch {
          stop()
        }
      }
      const end = () => {
        if (closed) return
        stop()
        controller.close()
      }
      // A member removed since the last check hears nothing more.
      const stillMember = async () => {
        if (pendingMembership) return pendingMembership
        if (now() - checkedAt < MEMBERSHIP_RECHECK_MS) return true
        pendingMembership = isMember()
          .catch(() => false)
          .then((member) => {
            checkedAt = now()
            pendingMembership = undefined
            if (!member) end()

            return member
          })

        return pendingMembership
      }

      unsubscribe = subscribe?.(teamId, (conversation) => {
        if (!seesChange(conversation, teamId, viewerId)) return
        const listed = conversation.userId === viewerId || isParticipant(conversation, viewerId)

        // Shows only in a list; the message itself was told when it was written.
        if (conversation.listedRow === 'activity' && !(listed && isSmall(conversation))) return
        const change: ConversationChange = {
          sessionId: conversation.sessionId,
          revision: conversation.transcriptUpdatedAt?.toISOString() ?? '',
          // Only who has the chat in their own list reads that list again.
          ...(listed && {
            ...(conversation.groupPhotoChanged && { groupPhotoChanged: true }),
            ...(conversation.runtimeMoved && { runtimeMoved: true }),
            ...(conversation.listedRow && { listedRow: conversation.listedRow }),
          }),
        }

        void stillMember()
          .then((member) => member && (mayHear?.(change.sessionId) ?? true))
          .then(
            (hears) => {
              if (hears) send(`data: ${JSON.stringify(change)}\n\n`)
            },
            () => {},
          )
      })
      unsubscribeBoards = subscribeBoards?.(teamId, (boardId) => {
        void stillMember().then((member) => {
          if (member) send(`event: board-change\ndata: ${JSON.stringify({ boardId })}\n\n`)
        })
      })
      unsubscribeBoardFolders = subscribeBoardFolders?.(teamId, (folderId) => {
        void stillMember().then((member) => {
          if (member) send(`event: board-folder-change\ndata: ${JSON.stringify({ folderId })}\n\n`)
        })
      })
      release = holdStream(end)
      send(': ready\n\n')
      timer = setInterval(() => {
        send(': heartbeat\n\n')
        void stillMember()
      }, heartbeatMs)
    },
    cancel: stop,
  })
}

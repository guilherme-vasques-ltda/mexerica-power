import { stillCurrent } from '../../account-request.ts'
import { getConversation } from '../../agent/conversations.ts'

import { closed, KEPT_MESSAGES, listedRows, mayKeep, messagesOf, rowsToKeep } from './record.ts'
import { aside, change, ownerOf, sessionOf, store, SWITCH_MS, switchedOn } from './session.ts'

import type { KeptRecord } from './record.ts'
import type { Read } from './session.ts'
import type {
  ListedConversation,
  ListedPage,
  ReadConversation,
} from '../../../shared/mexerica/kept-chats.ts'
import type { SignedIn } from '../../account-request.ts'
import type { ListConversationsOptions } from '../../agent/conversations-list.ts'

type DetailOptions = { tail?: number; runtimeState?: 'omit'; messages?: 'omit' }

const LIST_MS = 30_000
const CONFIRM_AFTER_MS = 8_000
const CONFIRM_EVERY_MS = 60_000

/** The server's own word that this person may not read the chat: deleted, or not theirs. */
const refused = (error: unknown) =>
  ['forbidden', 'not_found'].includes(String((error as { code?: unknown } | null)?.code))

const isSidebarPage = (options: ListConversationsOptions = {}) =>
  options.archived === 'exclude' &&
  options.sort === 'activity' &&
  (options.scope === 'mine' || options.scope === 'shared') &&
  (options.limit ?? 0) >= 100 &&
  !options.cursor &&
  !options.ownerId &&
  !options.search &&
  !options.lifecycle &&
  !options.pendingDecision

export function keepListing(
  account: SignedIn | null,
  teamId: string,
  options: ListConversationsOptions | undefined,
  page: ListedPage,
) {
  if (!account || !isSidebarPage(options)) return
  aside(async () => {
    const state = sessionOf(account)
    const kind = `${options!.scope!}:${options?.kind ?? 'agent'}`
    const key = `${teamId}:${kind}`
    const all = [...page.conversations, ...(page.parents ?? [])]
    const rows = JSON.stringify(all.map((row) => [row.sessionId, row.title, row.lastActiveAt]))
    const last = state.written.get(key)

    for (const row of all) if (closed(row)) state.read.delete(row.sessionId)
    // One that came, left or turned reserved is written at once; new activity can wait.
    const who = JSON.stringify(
      all.map((row) => `${row.sessionId} ${closed(row)}`).sort((a, b) => a.localeCompare(b)),
    )

    if (last?.who === who && Date.now() - last.at < (last.rows === rows ? SWITCH_MS : LIST_MS)) {
      if (state.confirm && (await switchedOn(account))) confirmSoon(account)

      return
    }
    if (!(await switchedOn(account))) return
    state.written.set(key, { teamId, kind, at: Date.now(), who, rows, all })
    let shut = new Set<string>()

    await change(account, (record) => {
      // Agents and their chats are listed apart, in any order: neither is judged without the other.
      const listed = [...state.written.values()].filter((list) => list.teamId === teamId)
      const every = listed.flatMap((list) => list.all)
      const known = listedRows(record, teamId, Date.now())
      const kept = new Map(rowsToKeep(every, known).map((row) => [row.sessionId, row]))

      shut = new Set(every.map((row) => row.sessionId).filter((id) => !kept.has(id)))
      const lists = listed.map((list) => [
        list.kind,
        { at: list.at, rows: list.all.flatMap((row) => kept.get(row.sessionId) ?? []) },
      ])

      return {
        lists: {
          ...record.lists,
          [teamId]: { ...record.lists[teamId], ...Object.fromEntries(lists) },
        },
        chats: record.chats.filter((chat) => !shut.has(chat.sessionId)),
      }
    })
    // A chat opened before the list was known could not be told to be the person's.
    if (last?.who !== who)
      for (const [sessionId, at] of state.opened) {
        const entry = state.read.get(sessionId)

        if (entry && !shut.has(sessionId)) await writeChat(account, entry.row, entry.read, at)
      }
    confirmSoon(account)
  })
}

/** The server answers again: what is kept is asked about, once, out of the way of the opening. */
function confirmSoon(account: SignedIn) {
  const state = sessionOf(account)

  // A server that fails is not asked about every chat again on each listing.
  if (!state.confirm || Date.now() - state.confirmedAt < CONFIRM_EVERY_MS) return
  state.confirm = false
  state.confirmedAt = Date.now()
  setTimeout(() => aside(() => confirmChats(account)), CONFIRM_AFTER_MS)
}

const readOf = (account: SignedIn, teamId: string, detail: ReadConversation): Read => ({
  teamId,
  sessionId: detail.sessionId,
  at: Date.now(),
  revision: detail.transcriptUpdatedAt ?? null,
  messages: messagesOf(detail, ownerOf(account).userId),
})

const without = (record: KeptRecord, sessionId: string): KeptRecord | null =>
  record.chats.some((chat) => chat.sessionId === sessionId)
    ? { ...record, chats: record.chats.filter((chat) => chat.sessionId !== sessionId) }
    : null

/** Writes a chat the person opened, or takes it out when it may no longer be kept. */
async function writeChat(account: SignedIn, detail: ListedConversation, read: Read, at: number) {
  if (!(await switchedOn(account))) return
  await change(account, (record) => {
    const { sessionId, teamId } = read

    if (!mayKeep(detail, listedRows(record, teamId, Date.now()))) return without(record, sessionId)
    const others = record.chats.filter((chat) => chat.sessionId !== sessionId)

    return { ...record, chats: [...others, { ...read, openedAt: at }] }
  })
}

/** A chat the server just sent whole. It is written once the person opens it, not on a prefetch. */
export function keepChat(
  account: SignedIn | null,
  teamId: string | undefined,
  options: DetailOptions | undefined,
  detail: ReadConversation,
) {
  if (!account || !teamId || options?.messages === 'omit') return
  if ((options?.tail ?? KEPT_MESSAGES) < KEPT_MESSAGES) return
  aside(async () => {
    const state = sessionOf(account)
    const { messages: _messages, ...row } = detail
    const entry = { row, read: readOf(account, teamId, detail) }

    state.read.delete(detail.sessionId)
    state.read.set(detail.sessionId, entry)
    if (state.read.size > KEPT_MESSAGES) state.read.delete(state.read.keys().next().value!)
    const at = state.opened.get(detail.sessionId)

    if (at !== undefined) await writeChat(account, row, entry.read, at)
  })
}

/** The server refused the chat: deleted, or no longer this person's to read. */
export function dropChat(account: SignedIn | null, sessionId: string, error: unknown) {
  if (!account || !refused(error)) return
  aside(async () => {
    const state = sessionOf(account)

    state.read.delete(sessionId)
    state.opened.delete(sessionId)
    await change(account, (record) => without(record, sessionId))
  })
}

/** Asks about each chat kept, also the ones nobody opens again. */
async function confirmChats(account: SignedIn) {
  const state = sessionOf(account)
  const { chats } = (await store()?.read(ownerOf(account))) ?? { chats: [] }

  for (const { teamId, sessionId, revision, openedAt } of chats) {
    stillCurrent(account)
    try {
      const head = await getConversation(sessionId, teamId, {
        tail: 1,
        messages: 'omit',
        runtimeState: 'omit',
      })

      // What was read earlier is older than this answer, and is never written over it.
      state.read.delete(sessionId)
      if ((head.transcriptUpdatedAt ?? null) !== revision) {
        const detail = await getConversation(sessionId, teamId, {
          tail: KEPT_MESSAGES,
          runtimeState: 'omit',
        })

        await writeChat(account, detail, readOf(account, teamId, detail), openedAt)
      } else
        await change(account, (record) =>
          mayKeep(head, listedRows(record, teamId, Date.now()))
            ? {
                ...record,
                chats: record.chats.map((chat) =>
                  chat.sessionId === sessionId ? { ...chat, at: Date.now() } : chat,
                ),
              }
            : without(record, sessionId),
        )
    } catch (error) {
      stillCurrent(account)
      if (refused(error)) {
        state.read.delete(sessionId)
        await change(account, (record) => without(record, sessionId))
      }
      // No answer: the next listing that arrives asks again.
      else state.confirm = true
    }
  }
}

/** The listing failed, so the connection may be gone: what is kept is confirmed when it returns. */
export function confirmLater(account: SignedIn | null) {
  if (account) sessionOf(account).confirm = true
}

/** Only for the server's own list of teams: what is of any other goes. */
export function keepOnlyTeams(account: SignedIn | null, teamIds: string[]) {
  if (!account) return
  aside(async () => {
    const { written, read } = sessionOf(account)

    for (const [key, list] of written) if (!teamIds.includes(list.teamId)) written.delete(key)
    for (const [id, entry] of read) if (!teamIds.includes(entry.read.teamId)) read.delete(id)
    await change(account, (record) => {
      const gone = (teamId: string) => !teamIds.includes(teamId)

      if (!Object.keys(record.lists).some(gone) && !record.chats.some((chat) => gone(chat.teamId)))
        return null

      return {
        lists: Object.fromEntries(Object.entries(record.lists).filter(([id]) => !gone(id))),
        chats: record.chats.filter((chat) => !gone(chat.teamId)),
      }
    })
  })
}

/** The person opened this chat, so what was read of it is worth keeping. */
export function markOpened(account: SignedIn, sessionId: string) {
  aside(async () => {
    const state = sessionOf(account)
    const at = Date.now()
    const entry = state.read.get(sessionId)

    state.opened.set(sessionId, at)
    if (entry) await writeChat(account, entry.row, entry.read, at)
  })
}

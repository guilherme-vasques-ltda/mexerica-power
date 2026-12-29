import type { AgentPersistedMessage } from '../../api/agent-types'
import type { PostDraftEvent } from '../../../shared/mexerica/post-draft.ts'

/** A post a Bot is still writing in a chat. In memory only: it is never a message of the chat. */
export type Draft = {
  id: string
  streamId: string
  channelId: string
  text: string
  startedAt: number
  /** The chat's last post when it began: the post it becomes comes after it. */
  after: string | undefined
  posted?: true
}

const PREFIX = 'post-draft:'
// The posted message is read right after the draft ends; this is for one that never shows.
const POSTED_MS = 10_000
// Long enough for the connection, or another wait on the same turn, to send the draft again.
const LOST_MS = 4_000
const NONE: Draft[] = []

export const draftId = (draft: Pick<Draft, 'id'>) => PREFIX + draft.id
export const isPostDraft = (messageId: string) => messageId.startsWith(PREFIX)

/** The drafts of every chat, and what each event does to them. */
export function createPostDrafts() {
  let drafts = NONE
  const byChat = new Map<string, Draft[]>()
  const lastPosts = new Map<string, string | undefined>()
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const listeners = new Set<() => void>()

  const set = (next: Draft[]) => {
    drafts = next
    byChat.clear()
    for (const draft of drafts)
      byChat.set(draft.channelId, [...(byChat.get(draft.channelId) ?? []), draft])
    for (const listener of listeners) listener()
  }
  const keep = (id: string) => {
    clearTimeout(timers.get(id))
    timers.delete(id)
  }
  const remove = (id: string) => {
    keep(id)
    if (drafts.some((draft) => draft.id === id)) set(drafts.filter((draft) => draft.id !== id))
  }
  const removeIn = (id: string, ms: number) => {
    keep(id)
    timers.set(
      id,
      setTimeout(() => remove(id), ms),
    )
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
    of: (channelId: string) => byChat.get(channelId) ?? NONE,
    /** The chat's last stored post, so a draft knows which posts came before it. */
    heard(channelId: string, last: string | undefined) {
      lastPosts.set(channelId, last)
    },
    remove,
    apply(event: PostDraftEvent) {
      if (event.type === 'stream-over') {
        for (const draft of drafts) {
          if (draft.streamId !== event.streamId || draft.posted) continue
          if (event.ended) remove(draft.id)
          else removeIn(draft.id, LOST_MS)
        }

        return
      }
      const { id, streamId, channelId } = event
      const draft = drafts.find((other) => other.id === id)

      if ('end' in event) {
        if (event.end === 'dropped') return remove(id)
        if (!draft) return
        set(drafts.map((other) => (other === draft ? { ...draft, posted: true } : other)))
        removeIn(id, POSTED_MS)

        return
      }
      // A piece before this one was missed: the post shows whole instead.
      if (event.from > (draft?.text.length ?? 0)) return remove(id)
      keep(id)
      const text = (draft?.text ?? '').slice(0, event.from) + event.text

      if (draft) set(drafts.map((other) => (other === draft ? { ...draft, text } : other)))
      else {
        const after = lastPosts.get(channelId)

        set([...drafts, { id, streamId, channelId, text, startedAt: Date.now(), after }])
      }
    },
  }
}

/** What a reader sees of a draft: a block the app draws from its whole source waits for its end. */
export function shownDraft(text: string): string {
  const fence = /(?:^|\n)[ \t]*(`{3,}|~{3,})[ \t]*(?:mexerica-|nuphos-|mermaid)[^\n]*(?:\n|$)/g
  let open: RegExpExecArray | null

  while ((open = fence.exec(text))) {
    const close = text.indexOf(`\n${open[1]!}`, fence.lastIndex - 1)

    if (close < 0) return text.slice(0, open.index)
    fence.lastIndex = close + 1 + open[1]!.length
  }

  return text
}

const textOf = (message: AgentPersistedMessage) =>
  message.parts.map((part) => (part as { text?: string }).text ?? '').join('')

/** The stored post each draft became, by draft id. */
export function postsOf(
  drafts: readonly Draft[],
  stored: readonly AgentPersistedMessage[],
  bot: string,
): Map<string, string> {
  const found = new Map<string, string>()
  const taken = new Set<string>()

  for (const draft of drafts) {
    const post = stored
      .slice(stored.findIndex((message) => message.id === draft.after) + 1)
      .find(
        (message) =>
          !taken.has(message.id) &&
          message.metadata?.sender?.id === bot &&
          textOf(message).startsWith(draft.text.trimEnd()),
      )

    if (!post) continue
    taken.add(post.id)
    found.set(draft.id, post.id)
  }

  return found
}

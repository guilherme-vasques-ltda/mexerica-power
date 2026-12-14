// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { block, line } from './redact'
import { id, parse, validate } from './rest-shared'

import type { Adapter, ProjectThread, Target } from './adapter'
import type { ApiRequest } from './rest-shared'

const LIST_LIMIT = 30
const PAGE = 200
const PAGES = 5
const owned = z.string().max(2000)
const thread = z.object({
  id,
  projectId: id.nullable(),
  authorId: z.string().max(200).nullable(),
  title: owned.nullable(),
  status: z.enum(['working', 'waiting', 'idle', 'failed', 'archived']),
  archived: z.boolean(),
  lastActivityAt: z.string().max(64).nullable(),
  needsYou: z.boolean().optional(),
  linearIssue: z.object({ key: z.string().max(64) }).nullable(),
  captain: z.object({ name: owned }).optional(),
})
const users = z.object({
  items: z
    .array(z.object({ id: z.string().max(200), name: owned.nullable().optional() }))
    .max(5000),
})
const messages = z.object({
  items: z
    .array(
      z.object({
        id: z.string().max(64),
        source: z.enum(['user', 'assistant', 'tool']),
        text: z.string().max(200_000),
        createdAt: z.string().max(64),
      }),
    )
    .max(PAGE),
  cursor: z.string().max(64).nullable(),
})

type Thread = z.infer<typeof thread>

const ISSUE = /^[A-Z][A-Z0-9]{0,9}-\d{1,7}$/
const PR =
  /https:\/\/github\.com\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+\/pull\/[1-9]\d{0,8}(?![\w/?#@:.-])/g
const date = (value: string | null) => (value && !Number.isNaN(Date.parse(value)) ? value : null)

function item(raw: Thread, token: string, names: Map<string, string>): ProjectThread {
  const captain = raw.captain ? line(raw.captain.name, token, 60) : ''
  const owner = raw.authorId ? line(names.get(raw.authorId) ?? '', token, 60) : ''
  const issue = raw.linearIssue?.key

  return {
    id: raw.id,
    title: line(raw.title ?? '', token, 120),
    status: raw.status === 'archived' ? 'idle' : raw.status,
    needsYou: raw.needsYou === true,
    lastActivityAt: date(raw.lastActivityAt),
    ...(captain ? { captain } : {}),
    ...(owner ? { owner } : {}),
    ...(issue && ISSUE.test(issue) ? { issue } : {}),
  }
}

/** Only https github.com pull request links, without user, port, query or fragment. */
export function pullRequests(text: string): string[] {
  return [...new Set(text.match(PR) ?? [])].slice(0, 5)
}

export function capyOverview(
  request: ApiRequest,
): Required<Pick<Adapter, 'overview' | 'thread' | 'owns'>> {
  async function names(token: string) {
    const list = parse(users, await request('capy', token, '/users'))

    return new Map(list.items.flatMap((user) => (user.name ? [[user.id, user.name]] : [])))
  }
  async function ownThread(target: Target, token: string, threadId: string) {
    const raw = parse(
      thread,
      await request('capy', token, `/threads/${encodeURIComponent(threadId)}`),
    )

    // A thread of any other project is unavailable, whatever the key could read.
    if (raw.id !== threadId || raw.projectId !== target.project)
      throw new Error('Destino divergente.')

    return raw
  }

  return {
    async owns(target, token, threadId) {
      validate(target, 'capy')
      if (!id.safeParse(threadId).success) return false
      const raw = parse(
        thread,
        await request('capy', token, `/threads/${encodeURIComponent(threadId)}`),
      )

      return raw.id === threadId && raw.projectId === target.project
    },
    async overview(target, token) {
      validate(target, 'capy')
      const page = parse(
        z.object({
          items: z.array(z.unknown()).max(LIST_LIMIT),
          cursor: z.string().max(512).nullable(),
        }),
        await request(
          'capy',
          token,
          `/threads?projectId=${encodeURIComponent(target.project)}&limit=${String(LIST_LIMIT)}`,
        ),
      )
      const rows = page.items.flatMap((raw) => {
        const parsed = thread.safeParse(raw)

        return parsed.success && parsed.data.projectId === target.project ? [parsed.data] : []
      })
      const live = rows.filter((row) => !row.archived && row.status !== 'archived')
      const people = live.some((row) => row.authorId)
        ? await names(token)
        : new Map<string, string>()

      return {
        threads: live.map((row) => item(row, token, people)),
        archived: rows.length - live.length,
        more: page.cursor !== null,
      }
    },
    async thread(target, token, threadId, from) {
      validate(target, 'capy')
      if (!id.safeParse(threadId).success) throw new Error('Destino divergente.')
      const raw = await ownThread(target, token, threadId)
      const people = raw.authorId ? await names(token) : new Map<string, string>()
      // Pages run oldest to newest. `from` is `r:<cursor>` for the page that held the last reply,
      // or `s:<cursor>` for where an unfinished scan stopped.
      const scan = from?.startsWith('s:') === true
      let cursor = from ? from.slice(2) : undefined
      let start = cursor
      let last: { text: string; at: string; start?: string } | null = null
      const activity: string[] = []
      let done = false

      for (let pageIndex = 0; pageIndex < PAGES; pageIndex++) {
        const after = cursor ? `&after=${encodeURIComponent(cursor)}` : ''
        const page = parse(
          messages,
          await request(
            'capy',
            token,
            `/threads/${encodeURIComponent(threadId)}/messages?limit=${String(PAGE)}${after}`,
          ),
        )

        for (const message of page.items) {
          if (!message.text.trim()) continue
          if (message.source === 'assistant')
            last = { text: message.text, at: message.createdAt, ...(start ? { start } : {}) }
          else if (message.source === 'tool') activity.push(message.text)
        }
        if (!page.cursor || page.cursor === cursor) {
          done = true
          break
        }
        cursor = page.cursor
        start = cursor
      }
      const base = item(raw, token, people)
      const anchor = last?.start ? { from: `r:${last.start}` } : {}

      // Never present an older reply as the newest one.
      if (!done || (scan && !last))
        return {
          detail: {
            ...base,
            lastReply: null,
            activity: [],
            pullRequests: [],
            incomplete: 'long_thread',
          },
          ...(!done && cursor ? { from: `s:${cursor}` } : {}),
        }

      return {
        detail: {
          ...base,
          lastReply: last ? { text: block(last.text, token, 3000), at: date(last.at) ?? '' } : null,
          activity: activity.slice(-5).map((text) => line(text, token, 160)),
          pullRequests: last ? pullRequests(last.text) : [],
        },
        ...anchor,
      }
    },
  }
}

// What the Bot and the app ask Otto about posts, shaped to the few fields they need.
import { callOtto, OttoError } from './client'
import { accountView, keyOf, markReconnect } from './connections'

import type { OttoDeps } from './client'
import type { OttoConnection } from './store'

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

const str = (value: unknown, max = 4000): string | null =>
  typeof value === 'string' && value ? value.slice(0, max) : null

export type OttoPostView = {
  postId: string
  network: string | null
  kind: string | null
  status: string | null
  title: string | null
  items: string[]
  scheduledAt: string | null
  scheduledAtLocal: string | null
  updatedAt: string | null
  ottoUrl: string | null
}

export function postView(raw: unknown, url?: unknown): OttoPostView | null {
  const post = record(raw)
  const postId = str(post.id ?? post.postId, 64)

  if (!postId) return null

  return {
    postId,
    network: str(post.network, 16),
    kind: str(post.kind, 16),
    status: str(post.status, 24),
    title: str(post.title, 200),
    items: list(post.items)
      .map((item) => str(record(item).text) ?? '')
      .filter(Boolean),
    scheduledAt: str(post.scheduledAt, 40),
    scheduledAtLocal: str(post.scheduledAtLocal, 40),
    updatedAt: str(post.updatedAt, 40),
    ottoUrl: str(url ?? post.url, 500),
  }
}

/** One call with the account's key; a refused key marks the account to reconnect. */
export async function otto(
  row: OttoConnection,
  tool: string,
  args: Record<string, unknown>,
  deps: OttoDeps = {},
): Promise<Record<string, unknown>> {
  try {
    return record(await callOtto(keyOf(row), tool, args, deps))
  } catch (error) {
    if (error instanceof OttoError && error.code === 'otto_key_invalid') await markReconnect(row)
    throw error
  }
}

export async function drafts(row: OttoConnection, limit: number, deps?: OttoDeps) {
  const reply = await otto(row, 'list_drafts', { limit }, deps)

  return list(reply.drafts)
    .map((draft) => postView(draft))
    .filter((post): post is OttoPostView => post !== null)
}

/** The drafts as the Bot reads them before asking: every word, the LinkedIn page and the images. */
export async function fullDrafts(row: OttoConnection, limit: number, deps?: OttoDeps) {
  const reply = await otto(row, 'list_drafts', { limit }, deps)

  return list(reply.drafts).flatMap((raw) => {
    const view = postView(raw)

    if (!view) return []
    const exact = exactOf(record(raw))

    return [{ ...view, items: exact.items, linkedinPage: exact.linkedinPage, images: exact.images }]
  })
}

const media = (value: Record<string, unknown>) =>
  ['images', 'media', 'mediaIds'].reduce((sum, key) => sum + list(value[key]).length, 0)

/** A draft exactly as Otto keeps it: every word, where it goes and how many images it carries. */
export type OttoExactDraft = {
  network: string | null
  kind: string | null
  items: string[]
  linkedinPage: string | null
  images: number
  ottoUrl: string
}

function exactOf(post: Record<string, unknown>): OttoExactDraft {
  const items = list(post.items).map(record)
  const page = post.linkedinOrganizationId ?? post.organizationId ?? null

  return {
    network: typeof post.network === 'string' ? post.network : null,
    kind: typeof post.kind === 'string' ? post.kind : null,
    items: items.map((item) => (typeof item.text === 'string' ? item.text : '')),
    linkedinPage: typeof page === 'string' || typeof page === 'number' ? String(page) : null,
    images: media(post) + items.reduce((sum, item) => sum + media(item), 0),
    ottoUrl: str(post.url ?? post.editUrl, 500) ?? 'https://otto.doti.gg',
  }
}

/** The draft by id in full, never cut, or null when it is not a draft. */
export async function exactDraft(
  row: OttoConnection,
  postId: string,
  deps?: OttoDeps,
): Promise<OttoExactDraft | null> {
  const reply = await otto(row, 'list_drafts', { limit: 50 }, deps)
  const post = list(reply.drafts)
    .map(record)
    .find((draft) => (draft.id ?? draft.postId) === postId)

  return post ? exactOf(post) : null
}

/** A draft by id among the most recent ones, or null when it is not a draft. */
export async function findDraft(row: OttoConnection, postId: string, deps?: OttoDeps) {
  return (await drafts(row, 50, deps)).find((post) => post.postId === postId) ?? null
}

export async function scheduled(row: OttoConnection, deps?: OttoDeps) {
  const reply = await otto(row, 'list_scheduled_posts', { limit: 50 }, deps)

  return {
    timezone: str(reply.timezone, 64),
    posts: list(reply.posts)
      .map((post) => postView(post))
      .filter((post): post is OttoPostView => post !== null),
  }
}

/** What the Bot needs to pick an account: its id, name, networks and pages. */
export const accountOut = (row: OttoConnection) => {
  const view = accountView(row)

  return {
    accountId: view.id,
    name: view.name,
    networks: view.networks,
    linkedinPages: view.pages,
    canPublish: view.canPublish,
  }
}

/** The person's own X posts, ranked, with the numbers that matter and the text kept short. */
export function radarView(reply: Record<string, unknown>) {
  const posts = list(reply.posts).map((item) => {
    const metric = record(record(item).metric)

    return {
      publishedAt: str(metric.publishedAt, 40),
      text: str(metric.text, 400),
      topic: str(metric.topic, 120),
      impressions: metric.impressions ?? null,
      likes: metric.likes ?? null,
      replies: metric.replies ?? null,
      reposts: metric.reposts ?? null,
      bookmarks: metric.bookmarks ?? null,
      score: record(item).score ?? null,
    }
  })

  return { network: 'x', posts, warning: str(reply.refreshWarning, 300) }
}

// A made-up Asana that answers the requests the Inbox makes, for tests. All of its data is invented.
import type { InboxFetch } from '../types'

export type FakeTask = {
  gid: string
  name: string
  created_at: string
  modified_at: string
  permalink_url: string
  projects: { name: string }[]
  due_on?: string | null
  due_at?: string | null
}

export type FakeStory = {
  gid: string
  created_at: string
  resource_subtype: string
  created_by?: { gid: string; name: string }
  assignee?: { gid: string }
  text?: string
}

type Failure = { status: number; body?: string; retryAfter?: number }

export const ME = '900'
export const OTHER = { gid: '901', name: 'Bruno Exemplo' }

export const fakeTask = (gid: string, over: Partial<FakeTask> = {}): FakeTask => ({
  gid,
  name: `Tarefa ${gid}`,
  created_at: '2026-12-01T10:00:00.000Z',
  modified_at: '2026-12-01T10:00:00.000Z',
  permalink_url: `https://app.asana.com/0/0/${gid}`,
  projects: [],
  ...over,
})

export const assigned = (gid: string, at: string): FakeStory => ({
  gid,
  created_at: at,
  resource_subtype: 'assigned',
  created_by: OTHER,
  assignee: { gid: ME },
})

export const comment = (gid: string, at: string, over: Partial<FakeStory> = {}): FakeStory => ({
  gid,
  created_at: at,
  resource_subtype: 'comment_added',
  created_by: OTHER,
  text: `Comentário ${gid}`,
  ...over,
})

const json = (value: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof value === 'string' ? value : JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })

export function fakeAsana() {
  const workspaces = [{ gid: '1', name: 'Oficina Exemplo' }]
  const tasks = new Map<string, FakeTask[]>()
  const stories = new Map<string, FakeStory[]>()
  const failures = new Map<string, Failure>()
  const calls: { url: URL; init: RequestInit }[] = []
  const fake = {
    workspaces,
    tasks,
    stories,
    /** Keyed by a piece of the path and query; the first that fits answers. */
    failures,
    calls,
    pageSize: 100,
    me: { gid: ME, name: 'Ana Exemplo', email: 'ana@example.test' },
    fetch: (async (target, init) => {
      const url = new URL(target)

      calls.push({ url, init })
      const asked = `${url.pathname}${url.search}`

      for (const [piece, { status, body, retryAfter }] of failures) {
        if (!asked.includes(piece)) continue
        const headers: Record<string, string> = retryAfter
          ? { 'retry-after': String(retryAfter) }
          : {}

        return json(body ?? { errors: [{ message: 'conteúdo do Asana' }] }, status, headers)
      }

      return answer(url, init)
    }) as InboxFetch,
    /** Back to one workspace and nothing else. */
    reset() {
      for (const each of [tasks, stories, failures]) each.clear()
      calls.length = 0
      workspaces.splice(0, workspaces.length, { gid: '1', name: 'Oficina Exemplo' })
      fake.pageSize = 100
      fake.me = { gid: ME, name: 'Ana Exemplo', email: 'ana@example.test' }
    },
    paths: () => calls.map(({ url }) => url.pathname),
    storyReads: () => calls.filter(({ url }) => url.pathname.endsWith('/stories')).length,
  }

  const page = (url: URL, rows: unknown[]) => {
    const from = Number(url.searchParams.get('offset') ?? 0)
    const to = from + fake.pageSize

    return json({
      data: rows.slice(from, to),
      next_page: to < rows.length ? { offset: String(to) } : null,
    })
  }

  function answer(url: URL, init: RequestInit): Response {
    const path = url.pathname

    if (path === '/-/oauth_token') {
      return json({ access_token: 'acesso', refresh_token: 'renovação', expires_in: 3600 })
    }
    if (path === '/-/oauth_revoke') return json({})
    if (init.method === 'POST') return json({}, 404)
    if (path === '/api/1.0/users/me') return json({ data: fake.me })
    if (path === '/api/1.0/workspaces') return page(url, workspaces)
    if (path === '/api/1.0/tasks') {
      return page(url, tasks.get(url.searchParams.get('workspace') ?? '') ?? [])
    }
    const task = /^\/api\/1\.0\/tasks\/(\d+)\/stories$/u.exec(path)?.[1]

    if (!task) return json({}, 404)
    const only = url.searchParams.get('resource_subtype')
    const rows = (stories.get(task) ?? []).filter((s) => !only || s.resource_subtype === only)

    return page(
      url,
      rows.toSorted((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)),
    )
  }

  return fake
}

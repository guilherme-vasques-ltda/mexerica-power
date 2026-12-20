// A simulated Otto MCP server for tests: whoami, drafts, schedules and publications in memory.
import { OTTO_ENDPOINT } from './client'

import type { OttoFetch } from './client'

type Draft = {
  id: string
  network: string
  kind: string
  items: { text: string }[]
  status: string
}

export function fakeOtto(options: { keys?: Record<string, string>; sse?: boolean } = {}) {
  const keys = options.keys ?? { otk_test_ana_0000000000: 'acct-ana' }
  const posts = new Map<string, Draft>()
  const calls: { tool: string; args: Record<string, unknown>; key: string }[] = []
  let seq = 0
  const newId = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`
  const reply = (body: unknown, session = true) =>
    new Response(
      options.sse ? `event: message\ndata: ${JSON.stringify(body)}\n\n` : JSON.stringify(body),
      {
        status: 200,
        headers: {
          'content-type': options.sse ? 'text/event-stream' : 'application/json',
          ...(session ? { 'mcp-session-id': 'sess-1' } : {}),
        },
      },
    )
  const result = (id: unknown, payload: unknown, isError = false) =>
    reply({
      jsonrpc: '2.0',
      id,
      result: isError
        ? { content: [{ type: 'text', text: String(payload) }], isError: true }
        : { content: [{ type: 'text', text: `\`\`\`json\n${JSON.stringify(payload)}\n\`\`\`` }] },
    })

  const tools: Record<string, (args: Record<string, unknown>, account: string) => unknown> = {
    whoami: (_args, account) => ({
      account: { id: account, name: 'Ana Souza', email: 'ana@exemplo.com.br', active: true },
      credential: {
        kind: 'api_key',
        scopes: ['content:read', 'drafts:write', 'publishing:execute'],
      },
      socialAccounts: [
        { network: 'x', status: 'active', name: 'Ana', handle: 'ana_exemplo' },
        { network: 'linkedin', status: 'expired', name: 'Ana Souza', handle: 'anasouza' },
        { network: 'threads', status: 'active', name: 'Ana', handle: 'ana.exemplo' },
      ],
      linkedinPages: [{ id: '123456', name: 'Loja Exemplo' }],
    }),
    create_post: (args) => {
      const draft = {
        id: newId(),
        network: typeof args.network === 'string' ? args.network : 'x',
        kind: args.format === 'thread' ? 'thread' : 'single',
        items: [{ text: `Post sobre: ${String(args.idea).slice(0, 40)}` }],
        status: 'draft',
      }

      posts.set(draft.id, draft)

      return {
        created: true,
        post: draft,
        url: `https://otto.doti.gg/p/${draft.id}`,
        verification: { verdict: null, findings: [] },
      }
    },
    edit_post: (args) => {
      const draft = posts.get(String(args.postId))

      if (!draft) throw new Error('Post não encontrado')
      draft.items = [{ text: `${draft.items[0]!.text} (${String(args.instruction)})` }]

      return { post: draft, verification: { verdict: null, findings: [] } }
    },
    list_drafts: () => ({ drafts: [...posts.values()].filter((post) => post.status === 'draft') }),
    delete_post: (args) => ({ deleted: posts.delete(String(args.postId)) }),
    list_scheduled_posts: () => ({
      timezone: 'America/Sao_Paulo',
      posts: [...posts.values()].filter((post) => post.status === 'scheduled'),
    }),
    show_schedule: () => ({ window: { start: '09:00', end: '10:00' }, occupied: [] }),
    suggest_schedule_times: () => ({ suggestions: [{ at: '2026-12-21T09:00:00-03:00' }] }),
    see_metrics: () => ({
      posts: [{ metric: { text: 'Um post', impressions: 10, likes: 2 }, score: 4 }],
    }),
    schedule_posts: (args) => {
      const draft = posts.get(String(args.postId))

      if (draft) Object.assign(draft, { status: 'scheduled', scheduledAt: args.at })

      return { items: [{ ok: true, postId: args.postId, scheduledAtLocal: args.at }] }
    },
    cancel_schedule: (args) => {
      for (const id of args.postIds as string[]) {
        const draft = posts.get(id)

        if (draft) draft.status = 'draft'
      }

      return { cancelled: args.postIds }
    },
    publish_post: (args) => {
      const draft = posts.get(String(args.postId))

      if (draft) draft.status = 'published'

      return { published: true, url: 'https://x.com/ana_exemplo/status/1' }
    },
  }

  const fetch: OttoFetch = async (url, init) => {
    if (url !== OTTO_ENDPOINT) throw new Error(`unexpected ${url}`)
    const auth = new Headers(init.headers).get('authorization') ?? ''
    const key = auth.replace(/^Bearer /u, '')
    const account = keys[key]

    if (!account) return new Response('unauthorized', { status: 401 })
    const body = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as {
      id?: number
      method: string
      params?: { name: string; arguments: Record<string, unknown> }
    }

    if (body.method === 'initialize') return result(body.id, { protocolVersion: '2025-06-18' })
    if (body.method === 'notifications/initialized') return new Response(null, { status: 202 })
    const name = body.params!.name
    const args = body.params!.arguments

    calls.push({ tool: name, args, key })
    try {
      return result(body.id, tools[name]!(args, account))
    } catch (error) {
      return result(body.id, (error as Error).message, true)
    }
  }

  return {
    fetch,
    posts,
    calls,
    tools: () => calls.map((call) => call.tool),
    addDraft: (text: string, status = 'draft') => {
      const draft = { id: newId(), network: 'x', kind: 'single', items: [{ text }], status }

      posts.set(draft.id, draft)

      return draft.id
    },
  }
}

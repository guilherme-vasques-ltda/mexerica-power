/* eslint-disable max-lines -- one simulated service, read top to bottom */
// A simulated Todoist (registration, OAuth, reads and Sync commands) for tests: in memory, with
// fictitious data only. It follows the documented rules the connector depends on: refresh tokens
// work once, a repeated command id is skipped, and a completed task does not open by id.
import { randomUUID } from 'node:crypto'

import { codeChallenge } from '../google-calendar/google-oauth'

import type { TodoistProject, TodoistSection, TodoistTask } from './api'
import type { TodoistFetch } from './http'

type Consent = { user: string; clientId: string; scopes: string[] }
type Account = {
  id: string
  email: string
  projects: TodoistProject[]
  sections: TodoistSection[]
  tasks: Map<string, TodoistTask>
  done: Map<string, string | null>
}
type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
type Done = { id: string } | { refused: string }
type Command = {
  type: string
  uuid: string
  temp_id?: string
  args: Record<string, Json | undefined>
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
const textOf = (value: Json | undefined) => (typeof value === 'string' ? value : '')

/** A project nobody else can open, as Todoist answers it: with a link key all the same. */
export const PRIVATE_PROJECT = {
  is_shared: false,
  public_access: false,
  access: { visibility: 'restricted' },
  public_key: 'link-key',
}
const refuse = (status: number, tag: string) => json(status, { error_tag: tag, error: tag })

export function fakeTodoist() {
  const accounts = new Map<string, Account>()
  const clients = new Map<string, { secret: string; scope: string }>()
  const codes = new Map<string, Consent & { challenge: string; redirectUri: string }>()
  const access = new Map<string, Consent>()
  const refresh = new Map<string, Consent>()
  const calls: { method: string; path: string; commands: Command[] }[] = []
  let seq = 0
  /** How many of the next requests to a path are done and then lose their answer. */
  let lost: { path: string; times: number } | null = null
  let failing: { path: string; status: number } | null = null
  let beforeCommands: (() => Promise<void>) | null = null
  let endsRenewal = true

  const addAccount = (name: string) => {
    const account: Account = {
      id: `user-${name}`,
      email: `${name}@example.com`,
      projects: [
        { id: `${name}-inbox`, name: 'Inbox', inbox_project: true, ...PRIVATE_PROJECT },
        { id: `${name}-casa`, name: 'Casa', ...PRIVATE_PROJECT },
        { id: `${name}-work`, name: 'Trabalho', ...PRIVATE_PROJECT, is_shared: true },
      ],
      sections: [{ id: `${name}-sec`, project_id: `${name}-casa`, name: 'Compras' }],
      tasks: new Map(),
      done: new Map(),
    }

    accounts.set(account.id, account)

    return account
  }

  const addTask = (account: Account, fields: Partial<TodoistTask> & { content: string }) => {
    const task: TodoistTask = {
      id: `task${String(++seq)}`,
      project_id: account.projects[1]!.id,
      section_id: null,
      parent_id: null,
      description: '',
      priority: 1,
      due: null,
      labels: [],
      checked: false,
      is_deleted: false,
      completed_at: null,
      ...fields,
    }

    account.tasks.set(task.id, task)

    return task
  }

  /** The consent screen: the person agrees, or picks read-only access. */
  const approve = (authorizeUrl: string, account: Account, readOnly = false) => {
    const url = new URL(authorizeUrl)
    const code = `code${String(++seq)}`
    const asked = (url.searchParams.get('scope') ?? '').split(',')

    codes.set(code, {
      user: account.id,
      clientId: url.searchParams.get('client_id') ?? '',
      redirectUri: url.searchParams.get('redirect_uri') ?? '',
      challenge: url.searchParams.get('code_challenge') ?? '',
      scopes: readOnly ? ['data:read'] : asked,
    })

    return { code, state: url.searchParams.get('state') ?? '' }
  }

  const issue = (consent: Consent) => {
    const tokens = {
      access_token: `access${String(++seq)}`,
      refresh_token: `refresh${String(++seq)}`,
    }

    access.set(tokens.access_token, consent)
    refresh.set(tokens.refresh_token, consent)

    return json(200, {
      ...tokens,
      token_type: 'Bearer',
      expires_in: 3600,
      scope: consent.scopes.join(' '),
    })
  }

  const token = (form: URLSearchParams) => {
    const client = clients.get(form.get('client_id') ?? '')

    if (!client || client.secret !== form.get('client_secret'))
      return json(400, { error: 'invalid_client' })
    if (form.get('grant_type') === 'refresh_token') {
      const used = form.get('refresh_token') ?? ''
      const consent = refresh.get(used)

      if (!consent) return json(400, { error: 'invalid_grant' })
      refresh.delete(used)

      return issue(consent)
    }
    const entry = codes.get(form.get('code') ?? '')

    codes.delete(form.get('code') ?? '')
    if (
      !entry ||
      entry.clientId !== form.get('client_id') ||
      entry.redirectUri !== form.get('redirect_uri') ||
      entry.challenge !== codeChallenge(form.get('code_verifier') ?? '')
    )
      return json(400, { error: 'bad_authorization_code' })

    return issue({ user: entry.user, clientId: entry.clientId, scopes: entry.scopes })
  }

  /** What Todoist fills in when only part of a date is sent. */
  const dueOf = (raw: unknown): TodoistTask['due'] => {
    const due = raw as { date?: string; string?: string; timezone?: string } | null

    if (!due) return null

    return {
      date: due.date ?? '2027-01-15',
      timezone: due.timezone ?? null,
      string: due.string ?? due.date ?? '',
      is_recurring: due.string?.startsWith('every') ?? false,
    }
  }

  const run = (account: Account, consent: Consent, { type, args }: Command): Done => {
    if (type === 'item_delete' && !consent.scopes.includes('data:delete'))
      return { refused: 'FORBIDDEN' }
    if (!consent.scopes.includes('data:read_write')) return { refused: 'FORBIDDEN' }
    const written = {
      ...(args.content === undefined ? {} : { content: args.content as string }),
      ...(args.description === undefined ? {} : { description: args.description as string }),
      ...(args.priority === undefined ? {} : { priority: Number(args.priority) }),
      ...(args.labels === undefined ? {} : { labels: args.labels as string[] }),
      ...(args.due === undefined ? {} : { due: dueOf(args.due) }),
    }

    if (written.content?.includes('REFUSE')) return { refused: 'INVALID_ARGUMENT_VALUE' }
    if (type === 'item_add') {
      const parent = account.tasks.get(textOf(args.parent_id))
      const task = addTask(account, {
        content: '',
        ...written,
        project_id: textOf(args.project_id),
        section_id: (args.section_id as string | undefined) ?? null,
        parent_id: parent?.id ?? null,
      })

      return { id: task.id }
    }
    const task = account.tasks.get(textOf(args.id))

    if (!task) return { refused: 'ITEM_NOT_FOUND' }
    if (type === 'item_update') Object.assign(task, written)
    if (type === 'item_delete') account.tasks.delete(task.id)
    if (type === 'item_close' || type === 'item_complete') {
      task.checked = true
      task.completed_at = new Date().toISOString()
    }
    if (type === 'item_uncomplete') {
      task.checked = false
      task.completed_at = null
    }
    if (type === 'item_move') {
      const section = account.sections.find((each) => each.id === args.section_id)
      const parent = account.tasks.get(textOf(args.parent_id))

      task.section_id = section?.id ?? null
      task.parent_id = parent?.id ?? null
      task.project_id = section?.project_id ?? parent?.project_id ?? textOf(args.project_id)
    }

    return { id: task.id }
  }

  const sync = (account: Account, consent: Consent, commands: Command[]) => {
    const statuses: Record<string, unknown> = {}
    const mapping: Record<string, string> = {}

    for (const command of commands) {
      const before = account.done.get(command.uuid)

      if (before !== undefined) {
        statuses[command.uuid] = 'ok'
        if (command.temp_id && before) mapping[command.temp_id] = before
        continue
      }
      const result = run(account, consent, command)

      if ('refused' in result) {
        statuses[command.uuid] = {
          error_tag: result.refused,
          http_code: { FORBIDDEN: 403, ITEM_NOT_FOUND: 404 }[result.refused] ?? 400,
        }
        continue
      }
      statuses[command.uuid] = 'ok'
      account.done.set(command.uuid, result.id)
      if (command.temp_id) mapping[command.temp_id] = result.id
    }

    return json(200, { sync_status: statuses, temp_id_mapping: mapping })
  }

  const read = (account: Account, url: URL): Response => {
    const path = url.pathname.replace('/api/v1', '')
    const query = url.searchParams
    const tasks = [...account.tasks.values()]
    const page = (rows: unknown[], key = 'results') => {
      const from = Number(query.get('cursor') ?? 0)
      const limit = Number(query.get('limit') ?? 50)

      return json(200, {
        [key]: rows.slice(from, from + limit),
        next_cursor: from + limit < rows.length ? String(from + limit) : null,
      })
    }

    if (path === '/user')
      return json(200, {
        id: account.id,
        email: account.email,
        full_name: 'Pessoa Teste',
        tz_info: { timezone: 'America/Sao_Paulo' },
      })
    if (path === '/projects') return page(account.projects)
    if (path === '/sections')
      return page(account.sections.filter((each) => each.project_id === query.get('project_id')))
    if (path.startsWith('/projects/')) {
      const project = account.projects.find((each) => each.id === path.slice(10))

      return project ? json(200, project) : refuse(404, 'NOT_FOUND')
    }
    if (path === '/tasks/completed/by_completion_date')
      return page(
        tasks.filter(
          (task) =>
            task.checked &&
            (!query.get('project_id') || task.project_id === query.get('project_id')),
        ),
        'items',
      )
    if (path === '/tasks' || path === '/tasks/filter')
      return page(
        tasks.filter(
          (task) =>
            !task.checked &&
            (!query.get('project_id') || task.project_id === query.get('project_id')) &&
            (!query.get('section_id') || task.section_id === query.get('section_id')) &&
            (!query.get('query') || task.content.includes(query.get('query') ?? '')),
        ),
      )
    const task = account.tasks.get(path.slice('/tasks/'.length))

    return task && !task.checked ? json(200, task) : refuse(404, 'NOT_FOUND')
  }

  const answer = async (url: URL, init: RequestInit): Promise<Response> => {
    const headers = new Headers(init.headers)
    const body = typeof init.body === 'string' ? init.body : ''

    if (url.pathname === '/oauth/register') {
      const client = { client_id: `tdd_${randomUUID()}`, client_secret: randomUUID() }

      clients.set(client.client_id, {
        secret: client.client_secret,
        scope: (JSON.parse(body) as { scope: string }).scope,
      })

      return json(201, client)
    }
    if (url.pathname === '/oauth/access_token') return token(new URLSearchParams(body))
    if (url.pathname === '/api/v1/revoke') {
      const [id, secret] = Buffer.from((headers.get('authorization') ?? '').slice(6), 'base64')
        .toString()
        .split(':')

      if (clients.get(id ?? '')?.secret !== secret) return json(401, { error: 'invalid_client' })
      const ending = new URLSearchParams(body).get('token') ?? ''

      access.delete(ending)
      if (endsRenewal) refresh.delete(ending)

      return json(200, {})
    }
    const consent = access.get((headers.get('authorization') ?? '').slice(7))
    const account = consent && accounts.get(consent.user)

    if (!consent || !account) return refuse(401, 'UNAUTHORIZED')
    if (url.pathname !== '/api/v1/sync') return read(account, url)
    await beforeCommands?.()

    return sync(
      account,
      consent,
      JSON.parse(new URLSearchParams(body).get('commands') ?? '[]') as Command[],
    )
  }

  const fetch: TodoistFetch = async (raw, init) => {
    const url = new URL(raw)
    const body = typeof init.body === 'string' ? init.body : ''

    calls.push({
      method: init.method ?? 'GET',
      path: url.pathname,
      commands:
        url.pathname === '/api/v1/sync'
          ? (JSON.parse(new URLSearchParams(body).get('commands') ?? '[]') as Command[])
          : [],
    })
    if (failing?.path === url.pathname) return refuse(failing.status, 'FAILED')
    const response = await answer(url, init)

    if (lost?.path === url.pathname && lost.times > 0) {
      lost.times--
      throw new Error('connection reset')
    }

    return response
  }

  return {
    fetch,
    calls,
    clients,
    addAccount,
    addTask,
    approve,
    /** The commands sent, in order. */
    sent: () => calls.flatMap((call) => call.commands),
    lose: (path: string, times: number) => {
      lost = { path, times }
    },
    fail: (path: string | null, status = 503) => {
      failing = path ? { path, status } : null
    },
    /** Something the person does while the commands are on their way. */
    meanwhile: (work: (() => Promise<void>) | null) => {
      beforeCommands = work
    },
    /** The access tokens lapse; the refresh tokens still work. */
    lapse: () => access.clear(),
    /** The person removes Mexerica in Todoist's own settings. */
    revokeAll: () => {
      access.clear()
      refresh.clear()
    },
    /** Todoist answers yes to a refresh token and leaves it working. */
    ignoreRenewalRevocation: () => {
      endsRenewal = false
    },
    live: () => access.size,
    renewable: () => refresh.size,
  }
}

export type FakeTodoist = ReturnType<typeof fakeTodoist>
export type FakeAccount = ReturnType<FakeTodoist['addAccount']>

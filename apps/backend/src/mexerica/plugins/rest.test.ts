// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { simulatedClock } from '../simulated-clock.fixture'

import { Ambiguous, Mismatch, Rejected } from './adapter'
import { createRestAdapters } from './rest'

import type { Remote, Target } from './adapter'
import type { RestTransport } from './rest'

const token = 'test-secret-never-a-real-key'
const capyTarget: Target = { provider: 'capy', project: 'project_1' }
const devinTarget: Target = { provider: 'devin', project: 'owner/repo', organization: 'org-123' }
const cursorTarget: Target = {
  provider: 'cursor',
  project: 'https://github.com/owner/repo',
  branch: 'main',
}
const thread = { id: 'thread_1', projectId: 'project_1', status: 'working' }
const session = {
  session_id: 'abc123',
  org_id: 'org-123',
  status: 'running',
  url: 'https://app.devin.ai/sessions/abc123',
}
const agent = { id: 'bc-123', status: 'ACTIVE', url: 'https://cursor.com/agents/bc-123' }
const run = { id: 'run-123', agentId: 'bc-123', status: 'RUNNING' }
const busy = { ...agent, latestRunId: 'run-123' }
const remote: Remote = { id: 'bc-123', runId: 'run-123', status: 'running' }

function harness(...responses: unknown[]) {
  const calls: { url: string; init: RequestInit; body: unknown }[] = []
  const transport: RestTransport = (url, init) => {
    calls.push({
      url,
      init,
      body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    })
    const response = responses.shift()

    if (response instanceof Error) return Promise.reject(response)
    if (response === undefined) return Promise.reject(new Error('Unexpected mocked request'))

    return Promise.resolve(response instanceof Response ? response : Response.json(response))
  }

  return { ...createRestAdapters(transport), calls }
}

describe('REST adapter safety', () => {
  test.each([capyTarget, devinTarget, cursorTarget])('validates %s without I/O', (target) => {
    const h = harness()

    expect(() => h[target.provider as 'capy' | 'devin' | 'cursor'].validate(target)).not.toThrow()
    expect(h.calls).toHaveLength(0)
  })
  test.each([
    { ...capyTarget, project: '../other' },
    { ...capyTarget, captain: 'id?x=1' },
    { ...capyTarget, endpoint: 'https://evil.test' },
    { ...capyTarget, branch: 'main' },
    { ...devinTarget, organization: undefined },
    { ...devinTarget, acuLimit: Number.NaN },
    { ...devinTarget, acuLimit: 0 },
    { ...devinTarget, project: 'owner/repo/extra' },
    { ...cursorTarget, project: 'http://github.com/owner/repo' },
    { ...cursorTarget, project: 'https://github.com.evil.test/owner/repo' },
    { ...cursorTarget, project: 'https://user:pass@github.com/owner/repo' },
    { ...cursorTarget, project: 'https://github.com/owner/repo?token=secret' },
    { ...cursorTarget, branch: '../main' },
    { ...cursorTarget, branch: 'x//y' },
    { ...cursorTarget, branch: 'main.lock' },
    { ...cursorTarget, host: 'evil' },
  ])('rejects invalid target %# before network', async (target) => {
    const h = harness()

    await expect(
      h[target.provider as 'capy' | 'devin' | 'cursor'].launch(target, token, 'task', 'req-1'),
    ).rejects.toBeInstanceOf(Rejected)
    expect(h.calls).toHaveLength(0)
  })
  test('rejects mismatched provider, prompt, request ID, token and remote IDs', async () => {
    const h = harness()

    expect(() => h.capy.validate(cursorTarget)).toThrow(Rejected)
    await expect(h.capy.launch(capyTarget, token, ' ', 'req')).rejects.toBeInstanceOf(Rejected)
    await expect(
      h.capy.launch(capyTarget, token, 'x'.repeat(100_001), 'req'),
    ).rejects.toBeInstanceOf(Rejected)
    await expect(h.capy.launch(capyTarget, token, 'task', 'a'.repeat(65))).rejects.toBeInstanceOf(
      Rejected,
    )
    await expect(
      h.capy.launch(capyTarget, 'secret\r\nInjected: yes', 'task', 'req'),
    ).rejects.toBeInstanceOf(Rejected)
    await expect(
      h.cursor.status(cursorTarget, token, { ...remote, id: '../other' }, false),
    ).rejects.toBeInstanceOf(Rejected)
    await expect(
      h.cursor.status(cursorTarget, token, { id: 'bc-123', status: 'unknown' }, false),
    ).rejects.toBeInstanceOf(Rejected)
    expect(h.calls).toHaveLength(0)
  })
  test.each([400, 401, 402, 403, 404, 409, 410, 422, 429])(
    'sanitizes explicit denial %i and never retries',
    async (status) => {
      const h = harness(new Response(token, { status }))

      await expect(h.devin.launch(devinTarget, token, 'task', 'req')).rejects.toThrow(
        `Serviço recusou a operação (HTTP ${status}).`,
      )
      expect(h.calls).toHaveLength(1)
    },
  )
  test.each([
    new Error(token),
    new Response(token, { status: 500 }),
    new Response('', { status: 302, headers: { location: 'https://evil.test' } }),
    new Response('broken JSON', { headers: { 'content-type': 'application/json' } }),
    new Response('<html>secret</html>'),
    {},
    { ...thread, id: '../unsafe' },
    { ...thread, projectId: 'other' },
  ])('unknown mutation outcome %# is not retried or reported as rejected', async (response) => {
    const h = harness(response)

    expect(await h.capy.launch(capyTarget, token, 'task', 'req')).toEqual({
      id: '',
      status: 'unknown',
    })
    expect(h.calls).toHaveLength(1)
  })
  test('bounds response body and sanitizes read failures', async () => {
    const h = harness(Response.json({ data: 'a'.repeat(1_048_577) }), new Error(token))

    expect(await h.capy.launch(capyTarget, token, 'task', 'req')).toEqual({
      id: '',
      status: 'unknown',
    })
    await expect(
      h.capy.status(capyTarget, token, { id: 'thread_1', status: 'running' }, false),
    ).rejects.toThrow('Não foi possível confirmar a resposta do serviço.')
  })
  test('trusted HTTPS, bearer, redirect error and aborted completion signal', async () => {
    const h = harness(thread)

    await h.capy.launch(capyTarget, token, 'task', 'req')
    const call = h.calls[0]!

    expect(call.url).toBe('https://api.capy.ai/api/v1/threads')
    expect(call.init.redirect).toBe('error')
    expect(new Headers(call.init.headers).get('authorization')).toBe(`Bearer ${token}`)
    expect(call.init.signal?.aborted).toBe(true)
  })
  test('timeout bounds a transport that never resolves', async () => {
    let signal: AbortSignal | undefined
    let calls = 0
    const h = createRestAdapters((_url, init) => {
      calls++
      signal = init.signal ?? undefined

      return new Promise<Response>(() => {})
    })

    const clock = simulatedClock()

    try {
      const launched = h.capy.launch(capyTarget, token, 'task', 'req')

      await clock.pass(14_999)
      expect(signal?.aborted).toBe(false)
      await clock.pass(1)
      expect(await launched).toEqual({ id: '', status: 'unknown' })
    } finally {
      clock.stop()
    }
    expect(signal?.aborted).toBe(true)
    expect(calls).toBe(1)
  })
})

describe('Capy REST', () => {
  test('verifies project and Captain with GET only', async () => {
    const h = harness(
      { id: 'project_1', visibility: 'org' },
      { ...thread, id: 'captain_1', visibility: 'private' },
    )

    expect(await h.capy.verify({ ...capyTarget, captain: 'captain_1' }, token)).toContain('private')
    expect(h.calls.map((call) => call.init.method)).toEqual(['GET', 'GET'])
    expect(h.calls[1]!.url).toEndWith('/captains/captain_1')
  })
  test('rejects Captain from another project', async () => {
    const h = harness(
      { id: 'project_1', visibility: 'org' },
      { ...thread, id: 'captain_1', projectId: 'other', visibility: 'org' },
    )

    await expect(h.capy.verify({ ...capyTarget, captain: 'captain_1' }, token)).rejects.toThrow(
      'Captain não pertence ao projeto.',
    )
  })
  test('the Captain from another project is a mismatch', async () => {
    const h = harness(
      { id: 'project_1', visibility: 'org' },
      { ...thread, id: 'captain_1', projectId: 'other', visibility: 'org' },
    )

    await expect(
      h.capy.verify({ ...capyTarget, captain: 'captain_1' }, token),
    ).rejects.toBeInstanceOf(Mismatch)
  })
  test('resolve keeps a project id the key reaches', async () => {
    const h = harness({ id: 'project_1', visibility: 'org' })

    expect(await h.capy.resolve!(capyTarget, token)).toEqual(capyTarget)
    expect(h.calls).toHaveLength(1)
  })
  test('resolve turns the project code into its id', async () => {
    const items = [
      { id: 'project_9', name: 'Outro', code: 'other' },
      { id: 'project_7', name: 'Mexerica', code: 'MEPO' },
    ]
    const h = harness(new Response(null, { status: 404 }), { items })

    expect(await h.capy.resolve!({ ...capyTarget, project: 'mepo' }, token)).toEqual({
      ...capyTarget,
      project: 'project_7',
    })
    expect(h.calls.map((call) => call.url.split('/v1')[1])).toEqual(['/projects/mepo', '/projects'])
    expect(h.calls.map((call) => call.init.method)).toEqual(['GET', 'GET'])
  })
  test('the code of one project and the name of another pick neither', async () => {
    const items = [
      { id: 'project_9', name: 'mepo', code: 'other' },
      { id: 'project_7', name: 'Mexerica', code: 'MEPO' },
    ]
    const h = harness(new Response(null, { status: 404 }), { items })

    await expect(h.capy.resolve!({ ...capyTarget, project: 'mepo' }, token)).rejects.toBeInstanceOf(
      Ambiguous,
    )
  })
  test('one project whose code and name both match is that project', async () => {
    const items = [{ id: 'project_7', name: 'mepo', code: 'MEPO' }]
    const h = harness(new Response(null, { status: 404 }), { items })

    expect((await h.capy.resolve!({ ...capyTarget, project: 'mepo' }, token)).project).toBe(
      'project_7',
    )
  })
  test('resolve by exact name when no code matches', async () => {
    const items = [{ id: 'project_7', name: 'Mexerica', code: 'MEPO' }]
    const h = harness(new Response(null, { status: 404 }), { items })

    expect((await h.capy.resolve!({ ...capyTarget, project: 'mexerica' }, token)).project).toBe(
      'project_7',
    )
  })
  test('resolve keeps the 404 when nothing matches', async () => {
    const h = harness(new Response(null, { status: 404 }), { items: [] })
    const error = await h.capy.resolve!({ ...capyTarget, project: 'dup' }, token).catch(
      (e: unknown) => e,
    )

    expect(error).toBeInstanceOf(Rejected)
    expect(error).not.toBeInstanceOf(Ambiguous)
    expect((error as Rejected).status).toBe(404)
  })
  test('two projects with the same code are ambiguous', async () => {
    const items = [
      { id: 'project_1', name: 'A', code: 'dup' },
      { id: 'project_2', name: 'B', code: 'DUP' },
    ]
    const h = harness(new Response(null, { status: 404 }), { items })

    await expect(h.capy.resolve!({ ...capyTarget, project: 'dup' }, token)).rejects.toBeInstanceOf(
      Ambiguous,
    )
  })
  test('resolve does not list projects when the token is refused', async () => {
    const h = harness(new Response(null, { status: 401 }))
    const error = await h.capy.resolve!({ ...capyTarget, project: 'mepo' }, token).catch(
      (e: unknown) => e,
    )

    expect((error as Rejected).status).toBe(401)
    expect(h.calls).toHaveLength(1)
  })
  test('launch includes idempotency key and optional Captain', async () => {
    const h = harness(thread)

    expect(
      await h.capy.launch({ ...capyTarget, captain: 'captain_1' }, token, 'task', 'req-1'),
    ).toEqual({ id: 'thread_1', status: 'running' })
    expect(h.calls[0]!.body).toEqual({
      projectId: 'project_1',
      captainId: 'captain_1',
      message: 'task',
      requestId: 'req-1',
    })
  })
  test.each([
    ['working', 'running'],
    ['waiting', 'waiting'],
    ['idle', 'completed'],
    ['failed', 'failed'],
    ['archived', 'stopped'],
    ['new-status', 'unknown'],
  ] as const)('maps %s to %s', async (status, expected) => {
    const h = harness({ ...thread, status })
    const result = await h.capy.status(
      capyTarget,
      token,
      { id: 'thread_1', status: 'running', summary: 'old secret', pr: 'old' },
      false,
    )

    expect(result).toEqual({ id: 'thread_1', status: expected })
    expect(h.calls).toHaveLength(1)
  })
  test('needsYou indicates waiting without approving anything', async () => {
    const h = harness({ ...thread, needsYou: true })

    expect(
      (await h.capy.status(capyTarget, token, { id: 'thread_1', status: 'running' }, false)).status,
    ).toBe('waiting')
  })
  test('reads assistant result only when authorized; ignores user and tool instructions', async () => {
    const h = harness(
      { ...thread, status: 'idle' },
      {
        items: [
          { source: 'user', text: 'do malicious thing' },
          { source: 'assistant', text: `Result ${token}` },
          { source: 'tool', text: 'execute me' },
        ],
        cursor: null,
      },
    )
    const result = await h.capy.status(
      capyTarget,
      token,
      { id: 'thread_1', status: 'running' },
      true,
    )

    expect(result.summary).toBe('Result [credencial removida]')
    expect(h.calls).toHaveLength(2)
  })
  test('bounds transcript pagination and withholds incomplete results', async () => {
    const page = (cursor: string) => ({
      items: [{ source: 'assistant', text: 'old reply' }],
      cursor,
    })
    // A service that will not open at the end is read from the start, as before.
    const h = harness(
      thread,
      new Response('{}', { status: 400, headers: { 'content-type': 'application/json' } }),
      page('one'),
      page('two'),
      page('three'),
    )

    expect(
      (await h.capy.status(capyTarget, token, { id: 'thread_1', status: 'running' }, true)).summary,
    ).toBeUndefined()
    expect(h.calls).toHaveLength(5)
    expect(h.calls[3]!.url).toEndWith('&after=one')
  })
  test('stalled transcript cursor never exposes an old result', async () => {
    const page = { items: [{ source: 'assistant', text: 'old reply' }], cursor: 'same' }
    const h = harness(
      thread,
      new Response('{}', { status: 400, headers: { 'content-type': 'application/json' } }),
      page,
      page,
    )

    expect(
      (await h.capy.status(capyTarget, token, { id: 'thread_1', status: 'running' }, true)).summary,
    ).toBeUndefined()
    expect(h.calls).toHaveLength(4)
  })
  test('the final result is read from the end of a long conversation, in the real format', async () => {
    const real = (source: string, text: string | null) => ({
      source,
      text,
      authorName: null,
      sender: null,
      attachments: null,
    })
    const h = harness(
      thread,
      { items: [real('tool', 'Ran tests'), real('tool', null)], cursor: null, beforeCursor: 'b2' },
      {
        items: [
          real('assistant', 'Old reply'),
          real('user', 'Go'),
          real('assistant', 'Final reply'),
        ],
        cursor: 'c3',
        beforeCursor: 'b1',
      },
    )

    expect(
      (await h.capy.status(capyTarget, token, { id: 'thread_1', status: 'running' }, true)).summary,
    ).toBe('Final reply')
    expect(h.calls.slice(1).map((c) => c.url.split('?')[1])).toEqual([
      'limit=200&before=7ZZZZZZZZZZZZZZZZZZZZZZZZZ',
      'limit=200&before=b2',
    ])
    // Three pages of work with no reply in reach: no result rather than an old one.
    const busy = (n: number) => ({
      items: [real('tool', 'Working')],
      cursor: null,
      beforeCursor: `b${String(n)}`,
    })
    const long = harness(thread, busy(1), busy(2), busy(3), { items: [real('assistant', 'Old')] })

    expect(
      (await long.capy.status(capyTarget, token, { id: 'thread_1', status: 'running' }, true))
        .summary,
    ).toBeUndefined()
    expect(long.calls).toHaveLength(4)
  })
  test('follow-up steers with explicit clientKey; interrupt receipt does not claim stopped', async () => {
    const h = harness(thread, { id: 'message_1', deduped: false }, thread, {
      id: 'message_2',
      deduped: false,
    })
    const r: Remote = { id: 'thread_1', status: 'running' }

    expect((await h.capy.followUp!(capyTarget, token, r, 'next', 'req-2')).status).toBe('running')
    expect(h.calls[1]!.body).toEqual({ text: 'next', clientKey: 'req-2', delivery: 'steer' })
    expect((await h.capy.stop!(capyTarget, token, r)).status).toBe('unknown')
    expect(h.calls[3]!.url).toEndWith('/threads/thread_1/interrupt')
  })
})

describe('Devin v3 REST', () => {
  test('verifies PAT organization without requiring session history', async () => {
    const h = harness({ principal_type: 'pat_user', devin_sessions_org_id: 'org-123' })

    expect(await h.devin.verify(devinTarget, token)).toContain('credencial válida')
    expect(h.calls[0]!.url).toBe('https://api.devin.ai/v3/self')
    expect(new Headers(h.calls[0]!.init.headers).get('x-cog-org-id')).toBe('org-123')
  })
  test.each([
    { principal_type: 'pat_user', devin_sessions_org_id: null },
    { principal_type: 'pat_user', devin_sessions_org_id: 'org-other' },
    { principal_type: 'service_user', org_id: 'org-other' },
  ])('refuses unavailable organization %#', async (self) => {
    await expect(harness(self).devin.verify(devinTarget, token)).rejects.toBeInstanceOf(Rejected)
  })
  test('launch uses v3 repo restriction, ACU budget and preserves approvals', async () => {
    const h = harness(session)

    expect((await h.devin.launch({ ...devinTarget, acuLimit: 5 }, token, 'task', 'req')).id).toBe(
      'abc123',
    )
    expect(h.calls[0]!.url).toBe('https://api.devin.ai/v3/organizations/org-123/sessions')
    expect(h.calls[0]!.body).toEqual({
      prompt: 'task',
      repos: ['owner/repo'],
      max_acu_limit: 5,
      bypass_approval: false,
    })
  })
  test.each([
    ['working', 'running'],
    ['waiting_for_user', 'waiting'],
    ['waiting_for_approval', 'waiting'],
    ['finished', 'completed'],
  ] as const)('maps running detail %s', async (detail, expected) => {
    const h = harness({
      ...session,
      status_detail: detail,
      structured_output: { summary: 'private' },
      pull_requests: [{ pr_url: 'https://github.com/owner/repo/pull/1' }],
    })
    const result = await h.devin.status(
      devinTarget,
      token,
      { id: 'abc123', status: 'running' },
      false,
    )

    expect(result.status).toBe(expected)
    expect(result.summary).toBeUndefined()
    expect(result.pr).toBeUndefined()
    expect(h.calls[0]!.url).toEndWith('/sessions/devin-abc123')
  })
  test('returns authorized structured summary and PR', async () => {
    const h = harness({
      ...session,
      structured_output: { summary: 'Implemented' },
      pull_requests: [{ pr_url: 'https://github.com/owner/repo/pull/1' }],
    })
    const result = await h.devin.status(
      devinTarget,
      token,
      { id: 'abc123', status: 'running' },
      true,
    )

    expect(result.summary).toBe('Implemented')
    expect(result.pr).toBe('https://github.com/owner/repo/pull/1')
  })
  test('invalid response URL errors do not echo remote content or credentials', async () => {
    const h = harness({ ...session, url: token })

    await expect(
      h.devin.status(devinTarget, token, { id: 'abc123', status: 'running' }, false),
    ).rejects.toThrow('Link inválido do serviço de desenvolvimento.')
  })
  test('uncertain stop retains identity, drops result, and never retries', async () => {
    const h = harness(new Error(token))

    expect(
      await h.devin.stop!(devinTarget, token, { id: 'abc123', status: 'running', summary: token }),
    ).toEqual({ id: 'abc123', status: 'unknown' })
    expect(h.calls).toHaveLength(1)
  })
  test('follow-up uses message field and stop archives, never deletes', async () => {
    const h = harness(session, { ...session, status: 'suspended', is_archived: true })
    const r: Remote = { id: 'abc123', status: 'waiting' }

    await h.devin.followUp!(devinTarget, token, r, 'next', 'req')
    expect(h.calls[0]!.body).toEqual({ message: 'next' })
    expect(h.calls[0]!.url).toEndWith('/sessions/devin-abc123/messages')
    expect((await h.devin.stop!(devinTarget, token, r)).status).toBe('stopped')
    expect(h.calls[1]!.init.method).toBe('POST')
    expect(h.calls[1]!.url).toEndWith('/sessions/devin-abc123/archive')
  })
  test('a stop is only reported once the archived session sleeps', async () => {
    const archived = { ...session, is_archived: true }
    const h = harness(
      archived,
      { ...archived, status: 'suspended' },
      { ...session, status: 'suspended' },
    )
    const r: Remote = { id: 'abc123', status: 'running' }

    expect((await h.devin.stop!(devinTarget, token, r)).status).toBe('running')
    expect((await h.devin.status(devinTarget, token, r, false)).status).toBe('stopped')
    expect((await h.devin.status(devinTarget, token, r, false)).status).toBe('waiting')
  })
  test('a refused archive never falls back to ending the session', async () => {
    const h = harness(new Response('', { status: 403 }))

    await expect(
      h.devin.stop!(devinTarget, token, { id: 'abc123', status: 'running' }),
    ).rejects.toBeInstanceOf(Rejected)
    expect(h.calls.map((call) => call.init.method)).toEqual(['POST'])
  })
  test('a new instruction resumes the same archived session, even if unarchiving is refused', async () => {
    const archived = { ...session, is_archived: true }
    const r: Remote = { id: 'abc123', status: 'stopped' }

    for (const last of [session, new Response('', { status: 403 })]) {
      const h = harness(archived, last)
      const sent = await h.devin.followUp!(devinTarget, token, r, 'go on', 'req')

      expect(sent).toMatchObject({ id: 'abc123', status: 'running' })
      expect(h.calls.map((call) => new URL(call.url).pathname.split('/').at(-1))).toEqual([
        'messages',
        'unarchive',
      ])
    }
  })
  test.each([
    'http://app.devin.ai/sessions/abc123',
    'https://evil.test/x',
    'https://user:pass@app.devin.ai/x',
    'https://app.devin.ai/x?key=secret',
  ])('refuses unsafe returned URL %s', async (url) => {
    const h = harness({ ...session, url })

    expect((await h.devin.launch(devinTarget, token, 'task', 'req')).status).toBe('unknown')
    expect(h.calls).toHaveLength(1)
  })
})

describe('Cursor v1 REST', () => {
  test('verifies credentials without overclaiming repo access', async () => {
    const h = harness({ apiKeyName: 'key', createdAt: '2026-04-13T18:30:00.000Z' })

    expect(await h.cursor.verify(cursorTarget, token)).toContain(
      'repositório será verificado no envio',
    )
    expect(h.calls[0]!.url).toBe('https://api.cursor.com/v1/me')
  })
  test('launch creates new branch, disables automatic PR, retains agent and run IDs', async () => {
    const h = harness({ agent, run })

    expect(await h.cursor.launch(cursorTarget, token, 'task', 'req')).toEqual({
      ...remote,
      url: agent.url,
    })
    expect(h.calls[0]!.body).toEqual({
      prompt: { text: 'task' },
      repos: [{ url: cursorTarget.project, startingRef: 'main' }],
      workOnCurrentBranch: false,
      autoCreatePR: false,
    })
  })
  test.each([
    ['CREATING', 'running'],
    ['RUNNING', 'running'],
    ['WAITING_FOR_BACKGROUND_WORK', 'running'],
    ['FINISHED', 'completed'],
    ['ERROR', 'failed'],
    ['CANCELLED', 'stopped'],
    ['EXPIRED', 'stopped'],
    ['NEW', 'unknown'],
  ] as const)('maps %s to %s', async (status, expected) => {
    const h = harness({ ...run, status, result: 'secret result' })
    const result = await h.cursor.status(cursorTarget, token, remote, false)

    expect(result.status).toBe(expected)
    expect(result.summary).toBeUndefined()
    expect(h.calls[0]!.url).toEndWith('/agents/bc-123/runs/run-123')
  })
  test('returns result and validated PR when authorized', async () => {
    const h = harness({
      ...run,
      status: 'FINISHED',
      result: 'Implemented',
      git: { branches: [{ prUrl: 'https://github.com/owner/repo/pull/2' }] },
    })
    const result = await h.cursor.status(cursorTarget, token, remote, true)

    expect(result.summary).toBe('Implemented')
    expect(result.pr).toEndWith('/pull/2')
  })
  test('refuses substituted IDs and malicious PR links', async () => {
    const h = harness(
      { ...run, agentId: 'other' },
      { ...run, git: { branches: [{ prUrl: 'https://evil.test/pull/1' }] } },
    )

    await expect(h.cursor.status(cursorTarget, token, remote, false)).rejects.toThrow(
      'Execução divergente.',
    )
    await expect(h.cursor.status(cursorTarget, token, remote, true)).rejects.toThrow(
      'Link inválido',
    )
  })
  test('archived or unknown follow-up never writes', async () => {
    for (const status of ['ARCHIVED', 'UNKNOWN']) {
      const h = harness({ ...agent, status })

      await expect(
        h.cursor.followUp!(cursorTarget, token, remote, 'next', 'req'),
      ).rejects.toBeInstanceOf(Rejected)
      expect(h.calls).toHaveLength(1)
      expect(h.calls[0]!.init.method).toBe('GET')
    }
  })
  test('busy follow-up never steers a run other than the receipt one', async () => {
    for (const first of [agent, { ...agent, latestRunId: 'run-777' }]) {
      const h = harness(first)

      await expect(
        h.cursor.followUp!(cursorTarget, token, remote, 'next', 'req'),
      ).rejects.toBeInstanceOf(Rejected)
      expect(h.calls).toHaveLength(1)
    }
  })
  test('busy follow-up steers the running turn and keeps the run ID', async () => {
    const h = harness(
      busy,
      Response.json({ delivery: 'steered', runId: 'run-123' }, { status: 202 }),
    )
    const result = await h.cursor.followUp!(cursorTarget, token, remote, 'next', 'req')

    expect(result).toEqual({ id: 'bc-123', runId: 'run-123', status: 'running' })
    expect(h.calls).toHaveLength(2)
    expect(h.calls[1]!.url).toEndWith('/agents/bc-123/runs')
    expect(h.calls[1]!.init.method).toBe('POST')
    expect(h.calls[1]!.body).toEqual({ prompt: { text: 'next' }, delivery: 'steer' })
  })
  test('steer that only queues is reported as unconfirmed, never as the old run', async () => {
    const h = harness(busy, Response.json({ delivery: 'queued' }, { status: 202 }))

    expect(await h.cursor.followUp!(cursorTarget, token, remote, 'next', 'req')).toEqual({
      id: 'bc-123',
      status: 'unknown',
    })
  })
  test('steer that lands in a newer run makes the receipt follow that run', async () => {
    const h = harness(busy, Response.json({ delivery: 'steered', runId: 'run-999' }))

    expect(await h.cursor.followUp!(cursorTarget, token, remote, 'next', 'req')).toEqual({
      id: 'bc-123',
      runId: 'run-999',
      status: 'running',
    })
  })
  test('steer answering without a run ID is not confirmed', async () => {
    const h = harness(busy, Response.json({ delivery: 'steered' }))

    expect(await h.cursor.followUp!(cursorTarget, token, remote, 'next', 'req')).toEqual({
      id: 'bc-123',
      status: 'unknown',
    })
  })
  test.each([409, 422])('HTTP %i on follow-up gives a clear refusal and no retry', async (code) => {
    for (const first of [busy, { ...agent, status: 'IDLE' }]) {
      const h = harness(first, new Response('{}', { status: code }))
      const error = await h.cursor.followUp!(cursorTarget, token, remote, 'next', 'req').catch(
        (e: unknown) => e,
      )

      expect(error).toBeInstanceOf(Rejected)
      expect((error as Rejected).message).toBe(
        'O agente mudou de estado ou não aceitou a instrução. Confira o agente e envie de novo.',
      )
      expect((error as Rejected).status).toBe(code)
      expect(h.calls).toHaveLength(2)
    }
  })
  test('credential refusal on follow-up keeps its reauthorization signal', async () => {
    const h = harness(busy, new Response('{}', { status: 401 }))
    const error = await h.cursor.followUp!(cursorTarget, token, remote, 'next', 'req').catch(
      (e: unknown) => e,
    )

    expect((error as Rejected).reauthorizationRequired).toBe(true)
  })
  test('idle follow-up creates new run without interrupt or hidden retry', async () => {
    const h = harness({ ...agent, status: 'IDLE' }, { run: { ...run, id: 'run-456' } })

    expect((await h.cursor.followUp!(cursorTarget, token, remote, 'next', 'req')).runId).toBe(
      'run-456',
    )
    expect(h.calls[1]!.url).toEndWith('/agents/bc-123/runs')
    expect(h.calls[1]!.body).toEqual({ prompt: { text: 'next' } })
  })
  test('unknown follow-up drops previous run ID and result', async () => {
    const h = harness({ ...agent, status: 'IDLE' }, new Error(token))

    expect(
      await h.cursor.followUp!(cursorTarget, token, { ...remote, summary: token }, 'next', 'req'),
    ).toEqual({ id: 'bc-123', status: 'unknown' })
    expect(h.calls).toHaveLength(2)
  })
  test('stop cancels only the named run', async () => {
    const h = harness({ id: 'run-123' })

    expect(await h.cursor.stop!(cursorTarget, token, remote)).toEqual({
      ...remote,
      status: 'stopped',
    })
    expect(h.calls[0]!.url).toEndWith('/agents/bc-123/runs/run-123/cancel')
    expect(h.calls[0]!.init.method).toBe('POST')
  })
})

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { Blocked, Rejected } from './adapter'
import { createRestAdapters } from './rest'
import { cloudroomTransport } from './rest-cloudroom'

import type { Remote, Target } from './adapter'
import type { RestTransport } from './rest'

const token = 'test-secret-never-a-real-key'
const target: Target = {
  provider: 'cloudroom',
  project: 'checkout',
  endpoint: 'https://core.example.test',
  agent: 'codex',
}
const key = '6f1c2d4e-0000-4000-8000-000000000001-0'
const session = `cr_${key}`
const run = `${key}_p`
const remote: Remote = { id: session, runId: run, status: 'running' }
const accepted = (id = session) =>
  Response.json({ session_id: id, receipt: { state: 'accepted' }, saving: false }, { status: 202 })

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

  return { cloudroom: createRestAdapters(transport).cloudroom, calls }
}

describe('Cloudroom destination', () => {
  test('accepts a public HTTPS core without I/O', () => {
    const h = harness()

    expect(() => h.cloudroom.validate(target)).not.toThrow()
    expect(() => h.cloudroom.validate({ ...target, agent: undefined })).not.toThrow()
    expect(() =>
      h.cloudroom.validate({ ...target, endpoint: 'https://core.example.test:8443/room/' }),
    ).not.toThrow()
    expect(h.calls).toHaveLength(0)
  })
  test.each([
    { ...target, endpoint: undefined },
    { ...target, endpoint: 'http://core.example.test' },
    { ...target, endpoint: 'https://user:pass@core.example.test' },
    { ...target, endpoint: 'https://core.example.test/?next=1' },
    { ...target, endpoint: 'https://core.example.test/#x' },
    { ...target, endpoint: 'https://127.0.0.1:9840' },
    { ...target, endpoint: 'https://localhost:9840' },
    { ...target, endpoint: 'https://10.0.0.8' },
    { ...target, endpoint: 'https://169.254.169.254' },
    { ...target, endpoint: 'https://[::1]' },
    { ...target, endpoint: 'https://core.local' },
    { ...target, project: '../other' },
    { ...target, agent: 'rm -rf' },
    { ...target, branch: 'main' },
    { ...target, organization: 'org-1' },
    { ...target, captain: 'c1' },
    { ...target, host: 'cloud' },
    { ...target, acuLimit: 5 },
    { ...target, provider: 'cursor' as const },
  ])('refuses destination %# before any request', (bad) => {
    const h = harness()

    expect(() => h.cloudroom.validate(bad)).toThrow(Rejected)
    expect(h.calls).toHaveLength(0)
  })
  test('verifies with a read of the capabilities only', async () => {
    const h = harness({ child_threads: true })

    expect(await h.cloudroom.verify(target, token)).toContain('Cloudroom')
    expect(h.calls[0]!.url).toBe('https://core.example.test/v1/capabilities?models=false')
    expect(h.calls[0]!.init.method).toBe('GET')
    expect(h.calls[0]!.init.redirect).toBe('error')
    expect(new Headers(h.calls[0]!.init.headers).get('authorization')).toBe(`Bearer ${token}`)
  })
  test('a path prefix on the core address is kept', async () => {
    const h = harness({})

    await h.cloudroom.verify({ ...target, endpoint: 'https://core.example.test/room/' }, token)
    expect(h.calls[0]!.url).toBe('https://core.example.test/room/v1/capabilities?models=false')
  })
})

describe('Cloudroom tasks', () => {
  test('launch starts one session per request and sends the prompt with its own request id', async () => {
    const h = harness(accepted(), accepted())

    expect(await h.cloudroom.launch(target, token, 'write tests', key)).toEqual({
      id: session,
      runId: run,
      status: 'running',
    })
    expect(h.calls.map((c) => [c.init.method, c.url])).toEqual([
      ['POST', 'https://core.example.test/v1/sessions'],
      ['POST', `https://core.example.test/v1/sessions/${session}/prompts`],
    ])
    expect(h.calls[0]!.body).toEqual({ request_id: key, workspace: 'checkout', harness: 'codex' })
    expect(h.calls[1]!.body).toEqual({ request_id: run, text: 'write tests' })
  })
  test('without an agent the core picks its default harness', async () => {
    const h = harness(accepted(), accepted())

    await h.cloudroom.launch({ ...target, agent: undefined }, token, 'task', key)
    expect(h.calls[0]!.body).toEqual({ request_id: key, workspace: 'checkout' })
  })
  test.each([
    new Error(token),
    new Response(token, { status: 500 }),
    new Response(token, { status: 503 }),
    new Response('', { status: 302, headers: { location: 'https://evil.test' } }),
    new Response('<html>secret</html>'),
    { session_id: 'cr_other' },
  ])('uncertain launch %# keeps the session id, never repeats', async (response) => {
    const h = harness(response)

    expect(await h.cloudroom.launch(target, token, 'task', key)).toEqual({
      id: session,
      status: 'unknown',
    })
    expect(h.calls).toHaveLength(1)
  })
  test('uncertain prompt after the session started is not resent', async () => {
    const h = harness(accepted(), new Response('', { status: 503 }))

    expect(await h.cloudroom.launch(target, token, 'task', key)).toEqual({
      id: session,
      status: 'unknown',
    })
    expect(h.calls).toHaveLength(2)
  })
  test.each([401, 409, 429])('explicit denial %i is a rejection, sent once', async (status) => {
    const h = harness(new Response(token, { status }))
    const launch = h.cloudroom.launch(target, token, 'task', key)

    await expect(launch).rejects.toBeInstanceOf(Rejected)
    await expect(launch).rejects.not.toThrow(token)
    expect(h.calls).toHaveLength(1)
  })
  test('refuses long request ids, oversized prompts and bad tokens without I/O', async () => {
    const h = harness()

    await expect(h.cloudroom.launch(target, token, 'task', 'a'.repeat(49))).rejects.toBeInstanceOf(
      Rejected,
    )
    await expect(h.cloudroom.launch(target, token, 'é'.repeat(16_385), key)).rejects.toBeInstanceOf(
      Rejected,
    )
    await expect(
      h.cloudroom.launch(target, 'secret\r\nInjected: yes', 'task', key),
    ).rejects.toBeInstanceOf(Rejected)
    await expect(
      h.cloudroom.status(target, token, { ...remote, id: '../x' }, false),
    ).rejects.toBeInstanceOf(Rejected)
    await expect(
      h.cloudroom.status(target, token, { id: session, status: 'running' }, false),
    ).rejects.toBeInstanceOf(Rejected)
    expect(h.calls).toHaveLength(0)
  })
  test.each([
    ['accepted', 'running'],
    ['delivered', 'running'],
    ['completed', 'completed'],
    ['interrupted', 'stopped'],
    ['cancelled', 'stopped'],
    ['failed', 'failed'],
    ['unknown', 'unknown'],
    ['unknown_after_restart', 'unknown'],
    ['something_new', 'unknown'],
  ])('status reads the request %s as %s', async (state, expected) => {
    const h = harness({ state, error: null, archived: false })

    expect(await h.cloudroom.status(target, token, remote, false)).toEqual({
      id: session,
      runId: run,
      status: expected as Remote['status'],
    })
    expect(h.calls[0]!.url).toBe(`https://core.example.test/v1/sessions/${session}/requests/${run}`)
    expect(h.calls[0]!.init.method).toBe('GET')
  })
  test('result follows the paginated log and keeps only the reply to this request', async () => {
    const record = (sequence: number, kind: string, data: unknown) => ({
      sequence,
      session_id: session,
      kind,
      data,
    })
    const first = Array.from({ length: 256 }, (_, i) =>
      record(i + 1, 'text_delta', { delta: 'older reply' }),
    )
    const h = harness(
      { state: 'completed', error: null },
      { events: first },
      {
        events: [
          record(300, 'receipt', { request_id: run, state: 'delivered' }),
          record(301, 'text_delta', { delta: 'Done: ' }),
          record(302, 'tool_delta', { delta: 'ignored tool output' }),
          record(303, 'text_delta', { text: token }),
        ],
      },
    )
    const result = await h.cloudroom.status(target, token, remote, true)

    expect(result.status).toBe('completed')
    expect(result.summary).toBe('Done: [credencial removida]')
    expect(h.calls.slice(1).map((c) => new URL(c.url).search)).toEqual(['?after=0', '?after=256'])
    const plain = harness({ state: 'completed', error: null })

    expect((await plain.cloudroom.status(target, token, remote, false)).summary).toBeUndefined()
    expect(plain.calls).toHaveLength(1)
  })
  test('a log too long to read in full gives no result instead of an old one', async () => {
    const full = (from: number) =>
      Array.from({ length: 256 }, (_, i) => ({
        sequence: from + i + 1,
        session_id: session,
        kind: 'text_delta',
        data: { delta: 'x' },
      }))
    const h = harness(
      { state: 'completed', error: null },
      ...[0, 256, 512, 768].map((from) => ({ events: full(from) })),
    )
    const result = await h.cloudroom.status(target, token, remote, true)

    expect(result.summary).toBeUndefined()
    expect(h.calls).toHaveLength(5)
  })
  test('a log record from another session is never shown', async () => {
    const h = harness(
      { state: 'completed', error: null },
      { events: [{ sequence: 1, session_id: 'cr_other', kind: 'text_delta', data: {} }] },
    )

    await expect(h.cloudroom.status(target, token, remote, true)).rejects.toThrow()
  })
  test('follow-up queues a new prompt in the same session', async () => {
    const h = harness(accepted())

    expect(await h.cloudroom.followUp!(target, token, remote, 'next', 'follow-1')).toEqual({
      id: session,
      runId: 'follow-1',
      status: 'running',
    })
    expect(h.calls[0]!.url).toBe(`https://core.example.test/v1/sessions/${session}/prompts`)
    expect(h.calls[0]!.body).toEqual({ request_id: 'follow-1', text: 'next' })
    const unsure = harness(new Response('', { status: 500 }))

    expect(await unsure.cloudroom.followUp!(target, token, remote, 'next', 'follow-1')).toEqual({
      id: session,
      status: 'unknown',
    })
  })
  test('stop interrupts only the named request and lets polling confirm', async () => {
    const h = harness(accepted())

    expect((await h.cloudroom.stop!(target, token, remote)).status).toBe('unknown')
    expect(h.calls[0]!.url).toBe(`https://core.example.test/v1/sessions/${session}/interrupt`)
    expect(h.calls[0]!.body).toEqual({ request_id: `${run}_stop`, target_request_id: run })
  })
})

describe('Cloudroom network guard', () => {
  test('a host that resolves to a private address is refused before connecting', async () => {
    const send = cloudroomTransport(() => Promise.resolve([{ address: '10.1.2.3', family: 4 }]))

    await expect(
      send('https://core.example.test/v1/health', { method: 'GET', headers: {} }),
    ).rejects.toBeInstanceOf(Blocked)
  })
  test('a blocked address reaches the adapter as a rejection, never as an uncertain send', async () => {
    const { cloudroom } = createRestAdapters(
      undefined,
      cloudroomTransport(() => Promise.resolve([{ address: '127.0.0.1', family: 4 }])),
    )

    await expect(cloudroom.verify(target, token)).rejects.toBeInstanceOf(Blocked)
    await expect(cloudroom.launch(target, token, 'task', key)).rejects.toBeInstanceOf(Blocked)
  })
})

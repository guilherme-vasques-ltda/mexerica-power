import { describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import {
  ReviewChanged,
  ReviewUnavailable,
  readRemoteState,
  readSendTool,
  sendOnce,
} from './gmail-review-composio'

import type { RemoteReads } from './gmail-review-composio'
import type { LocalState } from './gmail-review-snapshot'

// A synthetic tool description in the shape Composio's v3 tool endpoint returns.
// Not provider evidence: the live contract still has to be confirmed (see the PR).
const tool = (overrides: Record<string, unknown> = {}) => ({
  slug: 'GMAIL_SEND_EMAIL',
  toolkit: { slug: 'gmail' },
  version: '20251201_00',
  input_parameters: {
    type: 'object',
    required: ['recipient_email'],
    properties: {
      recipient_email: { type: 'string' },
      subject: { type: 'string' },
      body: { type: 'string' },
      is_html: { type: 'boolean' },
      cc: { type: 'array' },
    },
  },
  ...overrides,
})

const local: LocalState = {
  botId: 'bot',
  credentialId: 'cred',
  credentialFingerprint: 'fp',
  login: 'owner@example.test',
  composioAccountId: 'ca_1',
  composioUserId: 't:o',
  policyRevision: null,
}

describe('readSendTool', () => {
  test('accepts a concrete version and a schema with the three text fields', () => {
    const read = readSendTool(tool())

    expect(read).toMatchObject({
      slug: 'GMAIL_SEND_EMAIL',
      toolkit: 'gmail',
      version: '20251201_00',
      plainTextFlag: true,
    })
    expect(read?.schemaHash).toMatch(/^[0-9a-f]{64}$/u)
  })

  test('the schema hash ignores key order and follows any schema change', () => {
    const reordered = tool()
    const props = reordered.input_parameters.properties

    reordered.input_parameters = {
      properties: {
        body: props.body,
        cc: props.cc,
        is_html: props.is_html,
        subject: props.subject,
        recipient_email: props.recipient_email,
      },
      required: ['recipient_email'],
      type: 'object',
    } as typeof reordered.input_parameters
    expect(readSendTool(reordered)?.schemaHash).toBe(readSendTool(tool())?.schemaHash)
    const changed = tool()

    changed.input_parameters.properties.subject = { type: 'string', maxLength: 10 } as never
    expect(readSendTool(changed)?.schemaHash).not.toBe(readSendTool(tool())?.schemaHash)
  })

  test('refuses latest, a missing version and anything it cannot describe', () => {
    for (const meta of [
      tool({ version: 'latest' }),
      tool({ version: 'LATEST' }),
      tool({ version: undefined }),
      tool({ version: '' }),
      tool({ version: 'a b' }),
      tool({ slug: 'GMAIL_REPLY_TO_THREAD' }),
      tool({ toolkit: { slug: 'outlook' } }),
      tool({ input_parameters: undefined }),
      tool({ input_parameters: { properties: { recipient_email: {}, subject: {} } } }),
      tool({
        input_parameters: {
          properties: { recipient_email: {}, subject: {}, body: { type: 'object' } },
        },
      }),
      tool({
        input_parameters: {
          required: ['recipient_email', 'attachment'],
          properties: { recipient_email: {}, subject: {}, body: {}, attachment: {} },
        },
      }),
      null,
      'GMAIL_SEND_EMAIL',
    ]) {
      expect(readSendTool(meta)).toBeNull()
    }
  })
})

const reads = (overrides: Partial<RemoteReads> = {}): RemoteReads => ({
  account: async () => ({ status: 'ACTIVE', user_id: 't:o', toolkit: { slug: 'gmail' } }),
  profile: async () => ({ successful: true, data: { emailAddress: 'owner@example.test' } }),
  tool: async () => tool(),
  ...overrides,
})

describe('readRemoteState', () => {
  test('reads account, profile and tool', async () => {
    expect(await readRemoteState(local, reads())).toMatchObject({
      accountStatus: 'ACTIVE',
      accountUserId: 't:o',
      accountToolkit: 'gmail',
      verifiedLogin: 'owner@example.test',
      tool: { version: '20251201_00' },
    })
  })

  test('a profile with no address reads as no verified identity', async () => {
    const state = await readRemoteState(
      local,
      reads({ profile: async () => ({ successful: true, data: {} }) }),
    )

    expect(state.verifiedLogin).toBe('')
  })

  test('a refusal is a change; an outage, a rate limit or a failed profile is unavailable', async () => {
    const refused = new AppError(404, 'composio_request_failed', 'gone')
    const down = new AppError(502, 'composio_request_failed', 'down')
    const limited = new AppError(429, 'composio_rate_limited', 'slow')

    await expect(
      readRemoteState(local, reads({ account: () => Promise.reject(refused) })),
    ).rejects.toBeInstanceOf(ReviewChanged)
    await expect(
      readRemoteState(local, reads({ tool: () => Promise.reject(down) })),
    ).rejects.toBeInstanceOf(ReviewUnavailable)
    await expect(
      readRemoteState(local, reads({ tool: () => Promise.reject(limited) })),
    ).rejects.toBeInstanceOf(ReviewUnavailable)
    await expect(
      readRemoteState(local, reads({ account: () => Promise.reject(new TypeError('fetch')) })),
    ).rejects.toBeInstanceOf(ReviewUnavailable)
    await expect(
      readRemoteState(local, reads({ profile: async () => ({ successful: false, data: null }) })),
    ).rejects.toBeInstanceOf(ReviewUnavailable)
    await expect(
      readRemoteState(local, reads({ tool: async () => tool({ version: 'latest' }) })),
    ).rejects.toMatchObject({ reason: 'tool_incompatible' })
  })
})

describe('sendOnce', () => {
  const answer = (status: number, json?: unknown) => async () => ({ status, json })
  // What Gmail's messages.send answers, as the pinned send tool passes it on.
  const receipt = { id: '18c2f0a1b2c3d4e5', threadId: '18c2f0a1b2c3d4e5', labelIds: ['SENT'] }

  test('success without a concrete Gmail receipt is not "sent"', async () => {
    for (const data of [
      {},
      undefined,
      null,
      { id: '' },
      { id: 42, threadId: 'x' },
      { id: '18c2f0a1b2c3d4e5' },
      { threadId: '18c2f0a1b2c3d4e5' },
      { id: 'has spaces in it', threadId: '18c2f0a1b2c3d4e5' },
      { ...receipt, labelIds: ['DRAFT'] },
      { ...receipt, labelIds: ['SENT', 'DRAFT'] },
      { ...receipt, labelIds: ['DRAFT', 'SENT', 'INBOX'] },
      { response_data: { ...receipt, labelIds: ['SENT', 'DRAFT'] } },
      { response_data: {} },
      'sent',
    ]) {
      expect(await sendOnce('{}', 1, answer(200, { successful: true, data, error: null }))).toBe(
        'unknown',
      )
    }
  })

  test('sends the given bytes once to the send tool, with the given timeout', async () => {
    const calls: [string, string, number][] = []

    await sendOnce('{"x":1}', 1234, async (path, body, timeoutMs) => {
      calls.push([path, body, timeoutMs])

      return { status: 200, json: { successful: true, data: receipt, error: null } }
    })
    expect(calls).toEqual([['/tools/execute/GMAIL_SEND_EMAIL', '{"x":1}', 1234]])
  })

  test('only an unambiguous success is sent', async () => {
    expect(
      await sendOnce('{}', 1, answer(200, { successful: true, data: receipt, error: null })),
    ).toBe('sent')
    expect(
      await sendOnce('{}', 1, answer(200, { successful: true, data: { response_data: receipt } })),
    ).toBe('sent')
    expect(await sendOnce('{}', 1, answer(200, { successful: false, error: 'x' }))).toBe('unknown')
    expect(await sendOnce('{}', 1, answer(200, { successful: true, error: 'x' }))).toBe('unknown')
    expect(await sendOnce('{}', 1, answer(200))).toBe('unknown')
    expect(await sendOnce('{}', 1, answer(502, {}))).toBe('unknown')
    expect(await sendOnce('{}', 1, answer(408, {}))).toBe('unknown')
    expect(await sendOnce('{}', 1, answer(400, {}))).toBe('refused')
    expect(await sendOnce('{}', 1, answer(429, {}))).toBe('refused')
    expect(
      await sendOnce('{}', 1, () => Promise.reject(new DOMException('timeout', 'TimeoutError'))),
    ).toBe('unknown')
  })
})

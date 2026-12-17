import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { issueBody, linearIssueCreator } from './issue'

import type { SupportReport } from './store'

const report: SupportReport = {
  _id: new ObjectId('64b5f1c2e4b0a1d2c3e4f5aa'),
  userId: 'user-ana',
  teamId: 'team-1',
  sessionId: 'chat-1',
  origin: 'dev',
  kind: 'bug',
  title: 'The chat froze',
  description: 'After sending a message the chat stopped scrolling.',
  steps: '1. Open 2. Send',
  client: 'mexerica-desktop/0.172.0',
  platform: 'macos',
  runtime: 'claude-code',
  status: 'new',
  createdAt: new Date(0),
  expiresAt: new Date(1),
}

let fetchSpy: { mockRestore(): void } | undefined

afterEach(() => fetchSpy?.mockRestore())

describe('the issue for a sent report', () => {
  test('is neutral: what was approved, the app facts and the report id, never who', () => {
    const { title, description } = issueBody(report)

    expect(title).toBe('[Defect] The chat froze')
    expect(description).toContain('## Steps')
    expect(description).toContain('- App: mexerica-desktop/0.172.0')
    expect(description).toContain('- Source: @dev')
    expect(description).toContain('64b5f1c2e4b0a1d2c3e4f5aa')
    expect(description).not.toContain('user-ana')
    expect(description).not.toContain('team-1')
    expect(description).not.toContain('Screenshots')
    expect(issueBody({ ...report, images: 2 }).description).toContain(
      '- Screenshots: 2 (in Management)',
    )
    expect(description).not.toContain('chat-1')
  })

  test('created in the configured team', async () => {
    const spy = spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        data: {
          issueCreate: {
            success: true,
            issue: { identifier: 'MEP-9', url: 'https://linear.example/MEP-9' },
          },
        },
      }),
    )

    fetchSpy = spy
    const link = await linearIssueCreator({ apiKey: 'k', teamId: 'team-x' })(report)
    const [, init] = spy.mock.calls[0] as unknown as [string, { body: string }]

    expect(link).toEqual({
      state: 'created',
      identifier: 'MEP-9',
      url: 'https://linear.example/MEP-9',
    })
    expect(JSON.parse(init.body).variables.input.teamId).toBe('team-x')
  })

  test('a refusal or no destination is a failed link, never an error', async () => {
    fetchSpy = spyOn(globalThis, 'fetch').mockResolvedValue(new Response('no', { status: 401 }))

    expect(await linearIssueCreator({ apiKey: 'k', teamId: 't' })(report)).toEqual({
      state: 'failed',
    })
    expect(await linearIssueCreator({})(report)).toEqual({ state: 'failed' })
  })
})

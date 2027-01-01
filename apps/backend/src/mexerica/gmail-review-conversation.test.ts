import { join } from 'node:path'

import { afterAll, describe, expect, test } from 'bun:test'
import { noPlanFirst, usePlanFirst } from '@/lib/test/doubles/plan-first'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { conversationTeamApiRoute } from '@/routes/teams/conversation-api-routes'
import { dispatchConversationTeamApi } from '@/routes/teams/conversation-auth'

import { createGmailReviewProposalRoutes } from './gmail-review-proposal-routes'

import type { ProposalRouteDeps } from './gmail-review-proposal-routes'
import type { ConversationTeamAuthVariables } from '@/routes/teams/conversation-auth'

usePlanFirst(noPlanFirst)

// The skill's review mode (MEP-805) through the conversation team router, as a
// conversation's agent reaches it: the real script, the real curl, a real socket.
const TEAM = 'a'.repeat(24)
const script = join(
  import.meta.dir,
  '../lib/agent/builtin-skills/skills/google-workspace/scripts/gmail-review.sh',
)
const proposals: unknown[] = []
const deps: ProposalRouteDeps = {
  claims: (async () => ({
    aud: 'nuphos-preview-mcp',
    sub: 'owner',
    own: 'owner',
    sid: 'session-1',
    tid: TEAM,
    ori: 'https://api.test',
    hum: true,
    jti: 'jti-1',
    iat: 100,
    exp: 4_000_000_000,
    botId: 'bot-1',
  })) as unknown as ProposalRouteDeps['claims'],
  service: {
    propose: async (input) => {
      proposals.push(input)

      return {
        approvalId: 'review-1',
        status: 'pending',
        expiresAt: new Date('2026-12-15T12:10:00Z'),
      }
    },
  },
  enabled: () => true,
}

const app = new Hono<{ Variables: ConversationTeamAuthVariables }>()

app.onError(errorHandler)
app.use(
  '/teams/:teamId/*',
  async (c, next) => {
    c.set('conversationAgent', {
      userId: 'owner',
      sessionId: 'session-1',
      conversationOwnerUserId: 'owner',
    })
    await next()
  },
  dispatchConversationTeamApi,
)
app.route('/teams/:teamId/composio/gmail-reviews', createGmailReviewProposalRoutes(deps))

const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: app.fetch })

afterAll(() => server.stop(true))

describe('Gmail review through the conversation team router', () => {
  test('the proposal is a canonical conversation route; nothing else under it is', () => {
    expect(conversationTeamApiRoute('POST', '/composio/gmail-reviews')).toBe('canonical')
    expect(conversationTeamApiRoute('GET', '/composio/gmail-reviews')).toBeNull()
    expect(conversationTeamApiRoute('POST', '/composio/gmail-reviews/review-1')).toBeNull()
    expect(conversationTeamApiRoute('POST', '/composio/gmail-reviews/')).toBeNull()
  })

  test('gmail-review.sh proposes through the full router and reports the waiting review', async () => {
    proposals.length = 0
    // Asynchronous, so this process can answer the script's request.
    const child = Bun.spawn(['bash', script, TEAM], {
      env: {
        PATH: process.env.PATH ?? '/usr/bin:/bin',
        NUPHOS_TOKEN: 'conversation-token',
        NUPHOS_BACKEND_URL: `http://127.0.0.1:${server.port}`,
      },
      stdin: Buffer.from(
        JSON.stringify({ recipient_email: 'ana@example.test', subject: 'Oi', body: 'Olá' }),
      ),
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ])

    expect(stderr).toBe('')
    expect(exitCode).toBe(0)
    expect(stdout).toContain('Aguardando revisão no Desktop')
    expect(proposals).toHaveLength(1)
    expect(proposals[0]).toMatchObject({ mail: { subject: 'Oi', body: 'Olá' } })
  })
})

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { signClaims } from '@/lib/claude-code-preview/mcp-token'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'

import { catalogConnectionKey, classifyTool, resolveCatalogBot } from './composio-actions'
import { routineAllowsConnection } from './composio-action-parts'
import { connectionRef } from './connection-policy'
import { enforceCatalogActionProvenance } from './connector-provenance-catalog'

let revoked = false
let member = true
let conversation: Record<string, unknown> | null = null
let freshChecks: boolean[] = []

useTokenRevocation({
  isTokenRevoked: (_claims: unknown, fresh?: boolean) => {
    freshChecks.push(fresh === true)

    return Promise.resolve(revoked)
  },
})
useIdentity({
  getTeamMembership: () => Promise.resolve(member ? ({ role: 'MEMBER' } as never) : null),
})
useAgentDb({
  getConversationBySessionId: () => Promise.resolve(conversation as never),
  credentialSource: (c: unknown) => Promise.resolve(c as never),
})

const claims = (extra: Record<string, unknown> = {}) => ({
  aud: 'nuphos-preview-mcp',
  sub: 'alice',
  own: 'alice',
  sid: 'session-1',
  tid: 'team-1',
  ori: 'test',
  exp: Math.floor(Date.now() / 1000) + 300,
  iat: Math.floor(Date.now() / 1000),
  ...extra,
})
const bearer = (extra?: Record<string, unknown>) => `Bearer ${signClaims(claims(extra))}`

function reset() {
  revoked = false
  member = true
  conversation = { userId: 'alice', teamId: 'team-1', sessionId: 'bot-1' }
}

test('condition 1: only a valid, unrevoked, unlimited conversation token gets through', async () => {
  reset()
  const resolved = await resolveCatalogBot(bearer())

  expect(resolved).toMatchObject({ teamId: 'team-1', ownerUserId: 'alice', botId: 'bot-1' })
  expect(await resolved.stillAllowed()).toBe(true)
  for (const header of ['', 'Bearer nope', bearer({ exp: 1 }), bearer({ lim: { x: [] } })]) {
    await expect(resolveCatalogBot(header)).rejects.toMatchObject({ status: 403 })
  }
  revoked = true
  await expect(resolveCatalogBot(bearer())).rejects.toMatchObject({ status: 403 })
})

test('condition 4: only the owner, in a conversation of the team, while still a member', async () => {
  reset()
  await expect(resolveCatalogBot(bearer({ sub: 'bob', hum: true }))).rejects.toMatchObject({
    code: 'personal_credential_owner_only',
  })
  conversation = { userId: 'bob', teamId: 'team-1', sessionId: 'bot-1' }
  await expect(resolveCatalogBot(bearer())).rejects.toMatchObject({ status: 403 })
  conversation = { userId: 'alice', teamId: 'team-2', sessionId: 'bot-1' }
  await expect(resolveCatalogBot(bearer())).rejects.toMatchObject({ status: 403 })
  reset()
  member = false
  await expect(resolveCatalogBot(bearer())).rejects.toMatchObject({ status: 403 })
})

test('a routine can use only its declared service, not an earlier chat credential', async () => {
  reset()
  const old = await resolveCatalogBot(bearer({ tky: 'earlier' }))

  conversation = {
    ...conversation,
    claudeCodePreviewContext: { activeTurnKey: 'turn-1', activePackageConnections: ['gmail'] },
  }
  const header = bearer({
    aud: 'mexerica-package-routine',
    tky: 'turn-1',
    tor: 'trigger',
    routineConnections: ['gmail'],
  })
  const path = '/teams/team-1/composio-catalog-actions/execute'
  const bot = await resolveCatalogBot(header, path)

  expect(routineAllowsConnection(bot, 'gmail')).toBe(true)
  expect(routineAllowsConnection(bot, 'googledrive')).toBe(false)
  await expect(resolveCatalogBot(bearer({ tky: 'earlier' }), path)).rejects.toMatchObject({
    code: 'routine_connection_scope_invalid',
  })
  await expect(old.stillAllowed()).rejects.toMatchObject({
    code: 'routine_connection_scope_invalid',
  })
  reset()
  await expect(bot.stillAllowed()).rejects.toMatchObject({
    code: 'routine_connection_scope_invalid',
  })
})

test('a token revoked or a membership lost after the check is seen again before the call', async () => {
  reset()
  const resolved = await resolveCatalogBot(bearer())

  freshChecks = []
  revoked = true
  expect(await resolved.stillAllowed()).toBe(false)
  expect(freshChecks).toEqual([true])
  reset()
  member = false
  expect(await resolved.stillAllowed()).toBe(false)
})

test('effects come from Composio hints; none or contradictory hints leave the action unclassified', () => {
  expect(classifyTool(['readOnlyHint'])).toEqual(['read'])
  expect(classifyTool(['createHint', 'updateHint'])).toEqual(['create', 'edit'])
  expect(classifyTool(['destructiveHint', 'idempotentHint'])).toEqual(['delete'])
  expect(classifyTool(['readOnlyHint', 'destructiveHint'])).toBeNull()
  expect(classifyTool(['important'])).toBeNull()
  expect(classifyTool(undefined)).toBeNull()
})

test('a catalog connection is a stable policy reference of its own source', () => {
  const key = catalogConnectionKey('0123456789abcdef01234567')

  expect(key).toBe('composio:0123456789abcdef01234567')
  expect(connectionRef.parse(key)).toEqual({
    key,
    source: 'composio',
    id: '0123456789abcdef01234567',
  })
  expect(connectionRef.safeParse('composio:notion').success).toBe(false)
})

test('catalog action provenance stamps Gmail/Calendar writes, validates schemas, and blocks non-direct unstampable actions (MEP-900)', async () => {
  reset()
  conversation = {
    userId: 'alice',
    teamId: 'team-1',
    sessionId: 'bot-1',
    metadata: { source: 'app' },
    claudeCodePreviewContext: {
      activeTurnKey: 'turn-1',
      directTurnNonce: 'nonce-1',
      activeTurnOrigin: 'user',
      activeTurnHuman: true,
      ownerRequestId: 'msg-1',
    },
  }
  const directBot = await resolveCatalogBot(
    bearer({ hum: true, prv: 'owner_direct', req: 'nonce-1' }),
  )
  const gmailSend = {
    slug: 'GMAIL_SEND_EMAIL',
    toolkit: { slug: 'gmail' },
    input_parameters: { properties: { recipient_email: {}, subject: {}, body: {} } },
  }

  // Direct interactive owner turn runs unstamped, but still enforces shared argument and empty-body checks.
  expect(
    await enforceCatalogActionProvenance({
      bot: directBot,
      toolkit: 'gmail',
      action: gmailSend,
      effects: ['create'],
      arguments: { recipient_email: 'a@b.test', subject: 'Hi', body: 'Direct' },
    }),
  ).toEqual({ recipient_email: 'a@b.test', subject: 'Hi', body: 'Direct' })

  await expect(
    enforceCatalogActionProvenance({
      bot: directBot,
      toolkit: 'gmail',
      action: gmailSend,
      effects: ['create'],
      arguments: { recipient_email: 'a@b.test', subject: 'Empty body on direct' },
    }),
  ).rejects.toMatchObject({ status: 400, code: 'empty_mail_body' })

  await expect(
    enforceCatalogActionProvenance({
      bot: directBot,
      toolkit: 'gmail',
      action: gmailSend,
      effects: ['create'],
      arguments: { recipient_email: 'a@b.test', body: 'Direct', undeclared_extra: 1 },
    }),
  ).rejects.toMatchObject({ status: 400, code: 'unknown_tool_arguments' })

  // Direct owner turn can also run non-Google/Microsoft mutating catalog actions.
  expect(
    await enforceCatalogActionProvenance({
      bot: directBot,
      toolkit: 'notion',
      action: { slug: 'NOTION_ARCHIVE_PAGE', toolkit: { slug: 'notion' } },
      effects: ['delete'],
      arguments: { page_id: 'p1' },
    }),
  ).toEqual({ page_id: 'p1' })

  // Automated turn stamps Gmail writes and verifies schema properties.
  const autoBot = await resolveCatalogBot(bearer({ hum: false, prv: 'trigger' }))
  const stamped = await enforceCatalogActionProvenance({
    bot: autoBot,
    toolkit: 'gmail',
    action: gmailSend,
    effects: ['create'],
    arguments: { recipient_email: 'a@b.test', subject: 'Hi', body: 'Automated' },
  })

  expect(stamped.body).toBe(
    'Automated\n\n---\nTriggered automatically via Mexerica bot "bot:session-1" (trigger)',
  )

  // GMAIL_SEND_EMAIL with subject only (no body, no attachment) fails closed with 400 empty_mail_body (no deferValidation bypass).
  await expect(
    enforceCatalogActionProvenance({
      bot: autoBot,
      toolkit: 'gmail',
      action: gmailSend,
      effects: ['create'],
      arguments: { recipient_email: 'a@b.test', subject: 'Subject only' },
    }),
  ).rejects.toMatchObject({ status: 400, code: 'empty_mail_body' })

  // Missing schema on non-direct stamped Gmail write fails closed with 503.
  await expect(
    enforceCatalogActionProvenance({
      bot: autoBot,
      toolkit: 'gmail',
      action: { slug: 'GMAIL_SEND_EMAIL', toolkit: { slug: 'gmail' } },
      effects: ['create'],
      arguments: { recipient_email: 'a@b.test', body: 'Automated' },
    }),
  ).rejects.toMatchObject({ status: 503, code: 'provenance_schema_unavailable' })

  // Unstampable Gmail/Calendar or generic catalog writes fail closed with 403 in non-direct turns.
  await expect(
    enforceCatalogActionProvenance({
      bot: autoBot,
      toolkit: 'gmail',
      action: { slug: 'GMAIL_SEND_DRAFT', toolkit: { slug: 'gmail' } },
      effects: ['create'],
      arguments: { draft_id: 'd1' },
    }),
  ).rejects.toMatchObject({ status: 403, code: 'provenance_stamp_required' })

  await expect(
    enforceCatalogActionProvenance({
      bot: autoBot,
      toolkit: 'slack',
      action: { slug: 'SLACK_SEND_MESSAGE', toolkit: { slug: 'slack' } },
      effects: ['create'],
      arguments: { channel: 'C1', text: 'hi' },
    }),
  ).rejects.toMatchObject({ status: 403, code: 'provenance_stamp_required' })

  // Read-only catalog actions pass in automated turns.
  expect(
    await enforceCatalogActionProvenance({
      bot: autoBot,
      toolkit: 'notion',
      action: { slug: 'NOTION_SEARCH', toolkit: { slug: 'notion' } },
      effects: ['read'],
      arguments: { query: 'roadmap' },
    }),
  ).toEqual({ query: 'roadmap' })
})

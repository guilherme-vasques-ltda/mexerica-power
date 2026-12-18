import '@/routes/agent'

import { expect, test } from 'bun:test'

import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { useCredentialListing } from '@/lib/test/doubles/claude-code-credential-listing'
import { useDb } from '@/lib/test/doubles/db'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'

import { previewTurnAccess, renewPreviewTurnEnv } from './chat-preview-access'

import type { PreparedPreviewTurn } from './chat-preview-prepare'
import type { PreviewChatTurnArgs } from './chat-preview-turn'

useDb({ db: () => ({ collection: () => ({ findOne: () => Promise.resolve(null) }) }) })
useCredentialListing({
  listSelectedCredentials: () => Promise.resolve([]),
  listSessionCredentials: () => Promise.resolve({ selected: [], unselected: [] }),
})
useTokenRevocation({ waitPastSessionCutoffs: () => Promise.resolve() })

const path = '/agent-sessions/access-turn/teams/team-1/mcp-tools'
const args = {
  userId: 'owner',
  sessionId: 'access-turn',
  teamId: 'team-1',
  endpoint: { backendUrl: 'https://backend.example' },
} as unknown as PreviewChatTurnArgs
const prepared = {
  accessOptions: {},
  carried: [],
  clearActiveTurn: () => Promise.resolve(),
} as unknown as PreparedPreviewTurn

test('a turn starts with a 24h scoped token and renewal gets an 8h one', async () => {
  const access = await previewTurnAccess(args, prepared, () => undefined)
  const initial = access.runtimeEnv?.NUPHOS_TOKEN

  expect(initial).toBeDefined()
  const claims = verifyPreviewMcpToken(initial!, path)

  expect(claims).toMatchObject({ sid: 'access-turn', tid: 'team-1', sub: 'owner', own: 'owner' })
  expect(claims!.exp - claims!.iat).toBe(24 * 60 * 60)

  const renewed = (await renewPreviewTurnEnv(args, prepared)())?.NUPHOS_TOKEN

  expect(renewed).toBeDefined()
  const renewal = verifyPreviewMcpToken(renewed!, path)

  expect(renewal).toMatchObject({
    aud: claims!.aud,
    sid: claims!.sid,
    tid: claims!.tid,
    sub: claims!.sub,
    own: claims!.own,
  })
  expect(renewal!.exp - renewal!.iat).toBe(8 * 60 * 60)
})

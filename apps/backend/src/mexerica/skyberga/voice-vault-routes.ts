// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { decryptLinearSecret } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import { isShuttingDown } from '@/lib/lifecycle'
import { redisEnabled } from '@/lib/redis'
import { meterVoiceUse } from '@/mexerica/metering/sources'
import { sessionIsLive } from '@/mexerica/session-tunnels'
import { savedConsent } from '@/mexerica/voice/consent'
import { mongoVoiceCostDeps, refuseOverCap } from '@/mexerica/voice/cost/cap'
import {
  accountDeletionRequested,
  mongoVoiceKeyStore,
  reserveKeyCheck,
} from '@/mexerica/voice/key-store'
import { voiceKeyText } from '@/mexerica/voice/keys'

import { createVoiceVault } from './voice-vault'
import { VOICE_VAULT_MODEL } from './voice-vault-openai'
import { VOICE_VAULT_PATH } from './voice-vault-privacy'
import { redisVaultLeaseStore } from './voice-vault-store'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { ConversationTeamAuthVariables } from '@/routes/teams/conversation-auth'
import type { Context, Hono } from 'hono'

type Env = { Variables: TeamAuthVariables & ConversationTeamAuthVariables }
type Handler = ReturnType<typeof createVoiceVault>
type Proof = Parameters<typeof createVoiceVault>[0]['prove']

export const voiceVaultEnabled = () =>
  config.mexericaSkyberga.voiceVaultWebRTC &&
  config.mexericaSkyberga.liveProviders.includes('openai_live') &&
  config.mexericaVoice.enabled &&
  redisEnabled() &&
  !isShuttingDown()

export function skybergaVoiceVault(on: () => boolean, prove: Proof) {
  const keys = mongoVoiceKeyStore()
  const costs = mongoVoiceCostDeps()

  return createVoiceVault({
    enabled: () => on() && voiceVaultEnabled(),
    async policy({ userId, signInId }) {
      return (
        (await sessionIsLive(userId, signInId)) &&
        !(await accountDeletionRequested(userId)) &&
        (await savedConsent(userId, undefined))
      )
    },
    async privateConversation({ userId, teamId }, grant) {
      const { assertConversationSendable } = await import('@/routes/agent/team-scope')
      const row = await assertConversationSendable(grant.conversationId, userId, teamId).catch(
        (error: unknown) => {
          if (error instanceof AppError && (error.status === 403 || error.status === 409)) {
            return null
          }
          throw error
        },
      )

      return (
        row !== null &&
        row.userId === userId &&
        !row.external &&
        row.kind !== 'channel' &&
        !row.archivedAt &&
        !row.public &&
        !row.participantIds?.length &&
        (isBot(row) || generalAccessOf(row) === 'none')
      )
    },
    prove,
    async key(userId) {
      const row = await keys.get(userId, 'openai')

      if (!row || row.userId !== userId || row.provider !== 'openai' || row.status !== 'ok')
        return null

      return { revision: row.revision, open: () => voiceKeyText(decryptLinearSecret(row.secret)) }
    },
    invalidateKey: (userId, revision) =>
      keys.mark(userId, 'openai', revision, 'invalid', new Date()),
    meter: ({ userId, teamId }, requestId, seconds) =>
      meterVoiceUse({
        requestId,
        service: 'voice-live',
        provider: 'openai',
        model: VOICE_VAULT_MODEL,
        payerUserId: userId,
        teamId,
        units: { seconds },
        at: new Date(),
      }),
    async reserve(userId, kind) {
      if (kind === 'start') {
        try {
          await refuseOverCap(costs, userId, new Date())
        } catch (error) {
          if (error instanceof AppError && error.status === 429) return false
          throw error
        }
      }

      return reserveKeyCheck(
        `skyberga-voice-vault:${kind}:${userId}`,
        kind === 'offer' ? 12 : 3,
        kind === 'offer' ? 60_000 : 5 * 60_000,
      )
    },
    store: redisVaultLeaseStore,
  })
}

export function registerVoiceVaultRoutes(app: Hono<Env>, handler: Handler) {
  const handle = (action: Parameters<Handler>[1]) => (c: Context<Env>) => {
    const signInId = c.get('sessionId')

    if (
      !signInId ||
      c.get('cliToken') ||
      c.get('agentRun') ||
      c.get('conversationAgent') ||
      c.req.raw.headers.has('origin') ||
      c.req.raw.headers.has('sec-fetch-site') ||
      !/^Bearer \S+$/.test(c.req.header('authorization') ?? '')
    )
      return Response.json(
        { error: 'live_policy_denied' },
        {
          status: 403,
          headers: { 'cache-control': 'no-store' },
        },
      )

    return handler(
      { userId: c.get('userId'), teamId: c.get('teamId'), signInId },
      action,
      c.req.raw,
      c.req.param('callId'),
    )
  }

  app.get(`${VOICE_VAULT_PATH}/availability`, handle('availability'))
  app.post(`${VOICE_VAULT_PATH}/offer`, handle('offer'))
  app.post(`${VOICE_VAULT_PATH}/session`, handle('start'))
  app.get(`${VOICE_VAULT_PATH}/session/:callId`, handle('renew'))
  app.delete(`${VOICE_VAULT_PATH}/session/:callId`, handle('revoke'))
}

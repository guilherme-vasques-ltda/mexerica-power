// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import {
  isVoiceConnectionConfig,
  isVoiceConnectionId,
  resolveLiveConfig,
  VOICE_CONNECTION_PAYER,
} from '../../../../../../packages/skyberga/src/v1.4.ts'
import { sameGrant } from '../../mexerica/skyberga/safety-gate.ts'
import { sameLiveConfig } from '../../mexerica/skyberga/settings-wire.ts'
import { LiveFault } from './live-transport.ts'
import { beginVoiceVaultCall } from './voice-vault-call.ts'
import { voiceVaultApi } from './voice-vault-api.ts'
import type { AccountContext } from '../../../auth-session.ts'
import type {
  LiveConfig,
  SkybergaGrant,
  VoiceConnectionConsent,
  VoiceConnectionOffer,
  VoiceConnectionScope,
} from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { Events } from './live-transport.ts'
import type { OpenVoiceMedia } from './voice-media-window.ts'
import type { VoiceVaultScope } from './voice-vault-api.ts'

type Identity = { auth: AccountContext; teamId: string }
type Pending = Identity & {
  scope: VoiceVaultScope
  offer: VoiceConnectionOffer
  expiresLocally: number
}
type Current = Pending & { claimed: boolean; call: ReturnType<typeof beginVoiceVaultCall> }
type Options = {
  identity: () => Identity | null
  admits: (scope: VoiceConnectionScope, config: LiveConfig) => SkybergaGrant | null
  streamMatches: (grant: SkybergaGrant, config: LiveConfig) => boolean
  requestMicrophone?: () => Promise<boolean>
  media: OpenVoiceMedia
  fetch?: typeof fetch
  now?: () => number
}

const OFFER_MAX_LOCAL_MS = 30_000

export function createVoiceVault(options: Options) {
  const now = options.now ?? (() => performance.now())
  let pending: Pending | undefined
  let current: Current | undefined
  let revision = 0

  const matches = ({ auth, teamId }: Identity) => {
    const active = options.identity()

    return active?.auth === auth && active.teamId === teamId && !auth.signal.aborted
  }

  return {
    async prepare(request: VoiceConnectionScope, selected: unknown) {
      const attempt = ++revision

      pending = undefined
      if (!isVoiceConnectionConfig(selected)) return null
      const identity = options.identity()
      const config = resolveLiveConfig(selected)!
      const grant = options.admits(request, config)

      if (!identity || !grant || identity.auth.userId !== grant.userId) return null
      const scope = { grant, config, streamId: randomUUID() }
      const api = voiceVaultApi(identity, options.fetch)

      const stillAdmitted = () => {
        const active = options.admits(request, config)

        return attempt === revision && matches(identity) && active && sameGrant(active, grant)
      }

      if (!(await api.capability(grant)) || !stillAdmitted()) return null
      const since = now()
      const offer = await api.prepare(scope)
      const ttl = OFFER_MAX_LOCAL_MS - (now() - since)

      if (!stillAdmitted() || ttl <= 0) return null
      pending = { ...identity, scope, offer, expiresLocally: since + OFFER_MAX_LOCAL_MS }

      return { ...offer, expiresAt: Math.floor(Date.now() + ttl) }
    },
    async connect(
      this: void,
      grant: SkybergaGrant,
      config: LiveConfig,
      proof: VoiceConnectionConsent,
      signal: AbortSignal,
      events: Events,
    ) {
      const accepted = pending

      if (
        !accepted ||
        !matches(accepted) ||
        !isVoiceConnectionConfig(config) ||
        proof.payer !== VOICE_CONNECTION_PAYER ||
        proof.offerId !== accepted.offer.offerId ||
        now() >= accepted.expiresLocally ||
        !sameGrant(grant, accepted.scope.grant) ||
        !sameLiveConfig(config, accepted.scope.config)
      )
        throw new LiveFault('live_consent_revoked')
      pending = undefined
      if (options.requestMicrophone && !(await options.requestMicrophone()))
        throw new LiveFault('live_mic_permission_denied')
      if (signal.aborted || !matches(accepted) || !options.streamMatches(grant, config))
        throw new LiveFault('live_consent_revoked')
      const connected = beginVoiceVaultCall({
        ...accepted,
        api: voiceVaultApi(accepted, options.fetch),
        signal,
        authSignal: accepted.auth.signal,
        allowed: () =>
          current?.call === connected && matches(accepted) && options.streamMatches(grant, config),
        media: options.media,
        events,
        now,
      })

      current = { ...accepted, claimed: false, call: connected }

      return connected.connect()
    },
    authorize(
      this: void,
      op: 'live-voice-vault-claim' | 'live-voice-vault-status',
      grant: SkybergaGrant,
      config: unknown,
      streamId: unknown,
      offerId: unknown,
    ) {
      const session = current

      if (
        !session ||
        !matches(session) ||
        !isVoiceConnectionId(offerId) ||
        session.offer.offerId !== offerId ||
        session.scope.streamId !== streamId ||
        !isVoiceConnectionConfig(config) ||
        !sameLiveConfig(config, session.scope.config) ||
        !sameGrant(grant, session.scope.grant) ||
        !options.streamMatches(grant, config)
      )
        return false
      if (op === 'live-voice-vault-status') return session.claimed
      if (session.claimed) return false
      session.claimed = true

      return true
    },
    invalidate(this: void, immediate = false) {
      revision++
      pending = undefined
      const closed = current

      current = undefined
      closed?.call.close(immediate)
    },
  }
}

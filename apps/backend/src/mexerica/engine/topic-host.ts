import { config } from '@/config'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { getAgentDevice } from '@/lib/agent/devices/store'
import { RELAY_ID } from '@/mexerica/bot-topics/relay-types'

import { ENGINE, enginePlatform } from './report'

import type { ChatGrant } from './actions'
import type { PreviewMcpClaims } from '@/lib/claude-code-preview/mcp-token'

export type EngineTopicRelay = { version: 1; scope: 'topic' | 'root' | 'answer' }

export function isEngineTopicRelay(raw: unknown): raw is EngineTopicRelay {
  if (!raw || typeof raw !== 'object' || Object.keys(raw).length !== 2) return false
  const { version, scope } = raw as Partial<EngineTopicRelay>

  return version === 1 && (scope === 'topic' || scope === 'root' || scope === 'answer')
}

export function validTopicGrant(grant: ChatGrant) {
  const { botTopicRelay, botTopicQuestionIds, channels } = grant

  if (botTopicRelay === undefined) return botTopicQuestionIds === undefined
  if (!isEngineTopicRelay(botTopicRelay) || !Array.isArray(channels)) return false
  if (botTopicRelay.scope === 'answer')
    return (
      channels.length === 0 &&
      Array.isArray(botTopicQuestionIds) &&
      botTopicQuestionIds.length > 0 &&
      botTopicQuestionIds.every((id) => typeof id === 'string' && RELAY_ID.test(id))
    )

  return (
    botTopicQuestionIds === undefined &&
    channels.length <= (botTopicRelay.scope === 'topic' ? 0 : 1) &&
    channels.every((id) => typeof id === 'string' && id.length > 0)
  )
}

export function validEngineTopicClaims({ engine, sub, own, tky, tor }: PreviewMcpClaims) {
  if (!engine) return true

  return (
    validTopicGrant(engine) &&
    (!engine.botTopicRelay || (sub === own && Boolean(tky) && tky === engine.turn && Boolean(tor)))
  )
}

export function ownNativeProfile(userId: string, runtimeId?: string) {
  const ref = runtimeId && parseLocalRuntimeId(runtimeId)

  if (
    config.mexericaEngineEnabled &&
    ref &&
    ref.provider === ENGINE &&
    ref.userId === userId &&
    ref.instanceId
  )
    return ref
}

export async function liveNativeTopicProfile(userId: string, runtimeId?: string) {
  const ref = ownNativeProfile(userId, runtimeId)

  if (!ref) return
  const [presence, device] = await Promise.all([
    runtimePresenceStore().get(userId, ref.deviceId),
    getAgentDevice(userId, ref.deviceId),
  ])

  if (!device || device.box || !enginePlatform(device.platform)) return

  return presence?.status?.mexericaEngine?.profiles.find(
    (profile) =>
      profile.instanceId === ref.instanceId && profile.ready && profile.botTopicRelay === 1,
  )
}

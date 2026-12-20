import { recordUsage } from './events'

import type { KeySource, UsageUnits } from './events'
import type { AiCaller, AiUsage } from '@/mexerica/ai-gateway'
import type { CallSummary } from '@/mexerica/voice/relay/call'
import type { CallTicket } from '@/mexerica/voice/relay/limits'

/** Where a use came from, when the caller knows: the team, the Bot and who asked. */
export type UsageContext = { teamId?: string | null; botId?: string; actorUserId?: string }

/** One call to the transcription provider, as its caller saw it end. */
export type ProviderUse = {
  requestId: string
  payerUserId: string
  keySource: KeySource
  units: UsageUnits
  ok: boolean
  at: Date
  context?: UsageContext
  /** Mamute unless named. */
  provider?: string
}

const MAMUTE = 'mamute'

/** One Mexerica AI request: always on the server's gateway key. */
export const meterAiUsage = (usage: AiUsage, caller: AiCaller) =>
  recordUsage({
    requestId: usage.requestId,
    service: 'mexerica-ai',
    provider: 'cloudflare-ai-gateway',
    model: usage.route,
    payerUserId: usage.userId,
    actorUserId: caller.actorUserId,
    teamId: usage.teamId,
    botId: caller.botId,
    keySource: 'ours',
    units: { inputTokens: usage.promptTokens, outputTokens: usage.completionTokens },
    ok: usage.status >= 200 && usage.status < 300,
    estimatedCostUsd: usage.costUsd,
    at: usage.createdAt,
  })

export const meterTranscription = ({ context, provider, ...use }: ProviderUse) =>
  recordUsage({ ...context, ...use, service: 'transcription', provider: provider ?? MAMUTE })

export const meterTranslation = ({ context, ...use }: ProviderUse) =>
  recordUsage({ ...context, ...use, service: 'translation', provider: MAMUTE })

/** One live voice call, from its ticket and how it ended. Today only on the person's own key. */
export const meterVoiceCall = (
  ticket: Pick<
    CallTicket,
    'id' | 'userId' | 'teamId' | 'model' | 'provider' | 'sessionId' | 'botSettingsRevision'
  >,
  summary: CallSummary,
  at: Date,
) =>
  recordUsage({
    requestId: ticket.id,
    service: 'voice-live',
    provider: ticket.provider,
    model: ticket.model,
    payerUserId: ticket.userId,
    teamId: ticket.teamId,
    botId: ticket.botSettingsRevision ? ticket.sessionId : undefined,
    keySource: 'own',
    units: { seconds: summary.usageSeconds ?? summary.seconds },
    ok: summary.seconds > 0,
    at,
  })

/** One read-aloud, dictation or live preview on the person's own key, counts only. */
export const meterVoiceUse = (use: {
  requestId: string
  service: 'voice-speech' | 'voice-dictation' | 'voice-live'
  provider: string
  model: string | null
  payerUserId: string
  teamId?: string
  botId?: string
  units: UsageUnits
  ok?: boolean
  at: Date
}) => recordUsage({ ...use, model: use.model ?? undefined, keySource: 'own', ok: use.ok ?? true })

/** One Jev classification that reached the model; the server's own key, input tokens only. */
export const meterJevUse = (use: {
  requestId: string
  payerUserId: string
  teamId: string | null
  model: string
  inputTokens: number
  costUsd: number
  ok: boolean
  at: Date
}) =>
  recordUsage({
    requestId: use.requestId,
    service: 'jev',
    provider: 'cloudflare-ai-gateway',
    model: use.model,
    payerUserId: use.payerUserId,
    teamId: use.teamId,
    keySource: 'ours',
    units: { inputTokens: use.inputTokens },
    ok: use.ok,
    estimatedCostUsd: use.costUsd,
    at: use.at,
  })

/** One meeting bot lifecycle, recorded once per bot id upon termination. */
export const meterMeetingBot = (use: {
  botId: string
  payerUserId: string
  teamId: string
  parentBotSessionId?: string
  keySource: KeySource
  seconds: number
  ok: boolean
  at: Date
}) =>
  recordUsage({
    requestId: use.botId,
    service: 'meetings',
    provider: 'recall',
    payerUserId: use.payerUserId,
    teamId: use.teamId,
    botId: use.parentBotSessionId,
    keySource: use.keySource,
    units: { seconds: use.seconds },
    ok: use.ok,
    at: use.at,
  })

/** One external web/social search or fetch call, counted as one query. */
export const meterWebSearch = (use: {
  requestId: string
  provider: string
  payerUserId: string
  actorUserId?: string
  teamId?: string | null
  botId?: string
  keySource: KeySource
  estimatedCostUsd: number | null
  ok: boolean
  at: Date
}) =>
  recordUsage({
    requestId: use.requestId,
    service: 'web-search',
    provider: use.provider,
    payerUserId: use.payerUserId,
    actorUserId: use.actorUserId,
    teamId: use.teamId,
    botId: use.botId,
    keySource: use.keySource,
    units: { queries: 1 },
    ok: use.ok,
    estimatedCostUsd: use.estimatedCostUsd,
    at: use.at,
  })

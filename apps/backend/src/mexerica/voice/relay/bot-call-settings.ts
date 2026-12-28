import { AppError } from '@/lib/errors'

import { areaConflict } from '../bot-voice-areas'
import { scopedVoiceBot } from '../bot-voice-routes'
import { viewVoiceArea } from '../bot-voice-store'
import { retired } from '../live-catalog'
import { record } from '../live-sample'
import { liveTuning } from '../voice-tuning'

import { callRequest } from './requests'

import type { VoiceProvider } from '../capabilities'
import type { VoiceRouteDeps } from '../routes'
import type { CallTicket } from './limits'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'

type CallContext = Parameters<typeof scopedVoiceBot>[0]

export function botCallSettings(
  settings: MexericaVoiceSettings,
  deps: Pick<VoiceRouteDeps, 'bots' | 'ownedBot' | 'now'>,
  providers: () => readonly VoiceProvider[],
) {
  const botLive = async (c: CallContext, id: unknown) => {
    if (!settings.botVoice || typeof id !== 'string')
      throw new AppError(404, 'not_found', 'Bot not found')
    const bot = await scopedVoiceBot(c, id, deps.ownedBot)

    if (!bot) throw new AppError(404, 'not_found', 'Bot not found')
    const live = viewVoiceArea(await deps.bots.profile(bot), 'live')

    if (!live.value.enabled)
      throw new AppError(422, 'voice_choice_invalid', 'Live conversation is off for this Bot')

    return live
  }

  return {
    request: async (c: CallContext) => {
      const request = record(await c.req.json().catch(() => null))
      const live =
        request?.useBotSettings === true ? await botLive(c, request.sessionId) : undefined
      const picked = live?.value.choice
      const silence = live?.value.silenceSeconds
      const choice = callRequest(
        live ? { ...request, ...picked, ...(silence ? { silenceSeconds: silence } : {}) } : request,
        providers(),
        { seconds: settings.silenceSeconds, maxSeconds: settings.silenceMaxSeconds },
      )

      if (live && retired(choice.model, deps.now()))
        throw new AppError(
          422,
          'voice_model_unavailable',
          'This model is not available for live calls',
        )
      const delivery = picked ? liveTuning(choice.provider, choice.model, picked) : undefined

      return {
        ...choice,
        ...(live ? { botSettingsRevision: live.revision } : {}),
        ...(delivery ? { delivery } : {}),
        ...(settings.places && request?.places === true ? { places: true as const } : {}),
      }
    },
    confirm: async (c: CallContext, ticket: CallTicket) => {
      if (
        ticket.botSettingsRevision &&
        (await botLive(c, ticket.sessionId)).revision !== ticket.botSettingsRevision
      )
        throw areaConflict()
    },
  }
}

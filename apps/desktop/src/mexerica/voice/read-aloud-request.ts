import type { VoiceModelProvider } from '../../../shared/mexerica/voice/model-catalog'
import type { SpeechChoice } from './speech-voices'

export type ReadingOptions = {
  bot?: { teamId: string; botId: string; revision: string }
  language?: string
  account?: string
  reserve?: { revision: string; used: () => void }
  catalog?: 'read' | 'preview'
  maxChars?: number
  strict?: boolean
}

export function requestReading(
  request: string,
  provider: VoiceModelProvider,
  text: string,
  choice: SpeechChoice | undefined,
  language: string,
  options: ReadingOptions | undefined,
  reserveRevision?: string,
) {
  const { bot, catalog, account } = options ?? {}
  const reserveArgs: [] | [string | undefined, string | undefined] =
    reserveRevision || account ? [reserveRevision, account] : []

  if (bot)
    return window.api.mexericaSpeakAsBot(
      request,
      bot.teamId,
      bot.botId,
      text,
      bot.revision,
      ...reserveArgs,
    )
  if (catalog) {
    if (!choice || !account) throw new Error('Missing catalog voice selection')
    if (catalog === 'preview')
      return window.api.mexericaReadModelPreview(
        request,
        { provider, ...choice },
        language,
        account,
      )

    return window.api.mexericaSpeak(request, provider, text, choice, undefined, account, 1)
  }

  return window.api.mexericaSpeak(request, provider, text, choice, ...reserveArgs)
}

import { t } from '../../i18n'

import type { EngineMove } from '../../../shared/mexerica/pi-connections'

const searchOnPi = (research: boolean) =>
  research
    ? t(
        'The web search you confirm in the chat stays on the built-in AI. For this Agent to search on Pi, add your Exa or Firecrawl key in Settings > Web research and turn it on for the Agent.',
      )
    : t(
        'The web search you confirm in the chat stays on the built-in AI. On Pi, web search depends on the server administrator.',
      )

/** What the person reads before an Agent changes engines. */
export function words({ to, ownKey, publicSearch, unfinished }: EngineMove, research: boolean) {
  const session = t(
    'The bot starts a new session. Your conversation stays here. Only this bot changes.',
  )

  if (unfinished)
    return {
      action: t('Finish going back'),
      title: t('Finish going back to the built-in AI?'),
      description: t(
        'The Agent is already on the built-in AI, but some of its topics stayed on Pi. This brings them back too. Your conversations stay here.',
      ),
    }
  if (to === 'engine')
    return {
      action: t('Go back to the built-in AI'),
      title: t('Go back to the built-in AI?'),
      description: `${t(
        'The Agent stops using files and the terminal. What it made stays on the computer.',
      )} ${session}`,
    }
  const gains = t(
    'On Pi, the Agent can also use files and the terminal on its computer. The AI and the model stay the same, and you can go back whenever you want.',
  )
  const notices = [
    ownKey && t('Your access key is also kept in a file on that computer, for Pi to use.'),
    publicSearch && searchOnPi(research),
  ].filter(Boolean)

  return {
    action: t('Switch to Pi'),
    title: t('Switch this Agent to Pi?'),
    description: [gains, ...notices, session].join(' '),
  }
}

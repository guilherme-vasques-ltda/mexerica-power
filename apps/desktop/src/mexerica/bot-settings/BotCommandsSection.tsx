import { SummarySection } from '../../components/agent/summary/SummarySection'
import { t } from '../../i18n'

import { useBotCommands } from './useBotCommands'

/** The commands the Bot's AI last listed on this computer. They belong to that AI, so they only show. */
export function BotCommandsSection({
  bot,
  runtimeId,
}: {
  bot: string
  runtimeId: string | undefined
}) {
  const commands = useBotCommands(bot, runtimeId)

  return (
    <SummarySection title={t('Commands')}>
      <p className="text-xs text-tertiary">
        {t('Type / in the chat to use one. They come with the AI this Bot uses.')}
      </p>
      {commands.length === 0 ? (
        <p className="pt-1 text-[13px] text-secondary">
          {t('No commands yet. They show here after this Bot answers on this computer.')}
        </p>
      ) : (
        <ul className="divide-y divide-line-control/60 pt-1">
          {commands.map(({ name, description }) => (
            <li key={name} className="py-1.5 text-[13px]">
              <span dir="ltr" className="font-mono text-[12.5px] text-main">
                /{name}
              </span>
              {description && (
                <span dir="auto" className="block break-words text-xs text-secondary">
                  {description}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </SummarySection>
  )
}

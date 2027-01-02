import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { LoadFailed, SectionHeader } from '../../views/settings/shared'

import { useBotReactionsPreference, useReactionCapabilities, useSetBotReactions } from './state'

/** The person's switch for the bot's reactions and emoji. People's own reactions stay on. */
export function BotReactionsSection({ userId, sub }: { userId: string; sub?: boolean }) {
  const { botReactionsSetting } = useReactionCapabilities()
  const preference = useBotReactionsPreference(userId, botReactionsSetting)
  const save = useSetBotReactions(userId)

  if (!botReactionsSetting) return null

  return (
    <div>
      <SectionHeader
        sub={sub}
        title={t('Bot reactions and emoji')}
        description={t(
          'Bots react to your messages with emoji, use emoji in their replies and see how you reacted to theirs. Turn it off for plain-text replies with no reactions from bots. You can still react to messages.',
        )}
      />
      {preference.isError ? (
        <LoadFailed
          message={t('Could not load this setting')}
          onRetry={() => void preference.refetch()}
        />
      ) : (
        <div className="flex items-center justify-between gap-4">
          <span className="text-[13px] text-main">{t('Bot reactions and emoji')}</span>
          <Switch
            checked={preference.data?.botReactions ?? true}
            disabled={!preference.data || save.isPending}
            onChange={(on) => save.mutate(on)}
            label={t('Bot reactions and emoji')}
          />
        </div>
      )}
    </div>
  )
}

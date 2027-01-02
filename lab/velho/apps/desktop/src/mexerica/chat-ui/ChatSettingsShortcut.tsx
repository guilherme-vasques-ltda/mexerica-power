import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { CHAT_SETTINGS_ENTRY } from '../settings/chat-settings-entry'

export function ChatSettingsShortcut({
  teamId,
  onSelect,
}: {
  teamId: string | undefined
  onSelect: (section: string) => void
}) {
  if (!teamId) return null

  return (
    <section className="mt-6 border-t border-line-control pt-5">
      <h2 className="text-base font-semibold text-main">{t('In chat')}</h2>
      <p className="mt-1 text-sm text-tertiary">
        {t(
          'These settings apply to the whole team. Previews and maps can contact external services. Visuals can change what Bots produce.',
        )}
      </p>
      <Button
        className="mt-3 h-auto min-h-8 whitespace-normal py-1"
        size="sm"
        variant="secondary"
        onClick={() => onSelect(CHAT_SETTINGS_ENTRY)}
      >
        {t('Open {team} › {general}', { team: t('Team'), general: t('General') })}
      </Button>
    </section>
  )
}

import { t } from '../../i18n'
import { ReadFailed } from '../whatsapp/ReadFailed'

import { RoutineChecks } from './RoutineChecks'
import { useBotPackage } from './use-bot-packages'

export function InstalledRoutineChecks({
  teamId,
  bot,
  onNavigate,
}: {
  teamId: string
  bot: string
  onNavigate: () => void
}) {
  const read = useBotPackage(teamId, bot, true)
  const refresh = () => void read.refetch()

  if (read.isPending) return <p className="text-xs text-tertiary">{t('Loading…')}</p>
  if (read.isError) return <ReadFailed text={t('Could not check routines')} onRetry={refresh} />

  const own = read.data

  if (!own) return <p className="text-xs text-tertiary">{t('Unverified')}</p>

  const gmail = own.requirements.find(({ provider }) => provider === 'gmail')?.state
  const access =
    gmail === 'ready' ? t('Allowed') : gmail === 'missing' ? t('Unavailable') : t('Could not check')

  return (
    <div className="space-y-2">
      <p className="text-xs text-secondary">
        {t('Gmail access for this Agent')} · {access}
      </p>
      <RoutineChecks
        teamId={teamId}
        bot={bot}
        routines={own.routineChecks}
        refresh={refresh}
        onNavigate={onNavigate}
      />
    </div>
  )
}

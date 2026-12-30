import { t } from '../../i18n'
import { openBotEditor } from '../bot-settings/openBotEditor'
import { ReadFailed } from '../whatsapp/ReadFailed'

import { providerName } from './contract'
import { RoutineChecks } from './RoutineChecks'
import { useBotPackage } from './use-bot-packages'

import type { BotPackageCard, RequirementState } from './contract'

const access: Record<RequirementState, () => string> = {
  ready: () => t('Allowed'),
  missing: () => t('Unavailable'),
  unknown: () => t('Could not check'),
}

export function InstalledRoutineChecks({
  teamId,
  bot,
  names,
  onNavigate,
}: {
  teamId: string
  bot: string
  names: BotPackageCard['routines']
  onNavigate: () => void
}) {
  const read = useBotPackage(teamId, bot, true)
  const refresh = () => void read.refetch()

  if (read.isPending) return <p className="text-xs text-tertiary">{t('Loading…')}</p>
  if (read.isError) return <ReadFailed text={t('Could not check routines')} onRetry={refresh} />

  const own = read.data

  if (!own) return <p className="text-xs text-tertiary">{t('Unverified')}</p>

  return (
    <div className="space-y-2">
      {own.requirements.map(({ provider, state }) => (
        <p key={provider} className="text-xs text-secondary">
          <bdi>{providerName(provider)}</bdi> · {access[state]()}
        </p>
      ))}
      <RoutineChecks
        teamId={teamId}
        routines={own.routineChecks}
        names={names}
        refresh={refresh}
        onOpenAutomations={() => {
          onNavigate()
          openBotEditor(bot, 'automations')
        }}
      />
    </div>
  )
}

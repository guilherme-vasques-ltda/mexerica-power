// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { setSpecialistPilot, useSpecialistPilot } from './preference'

export function SpecialistPilotSetting({ teamId, userId }: { teamId: string; userId: string }) {
  const enrolled = useSpecialistPilot(teamId, userId)
  const title = t('Try specialist suggestions')

  return (
    <div className="mt-5 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-main">{title}</p>
        <p className="mt-1 text-[12px] text-tertiary">
          {t(
            'Show suggestions for this team on this computer. Review what to take before switching Agents.',
          )}
        </p>
      </div>
      <Switch
        checked={!!enrolled}
        label={title}
        onChange={(on) => setSpecialistPilot(teamId, userId, on)}
      />
    </div>
  )
}

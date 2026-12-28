import { SummarySection } from '../../components/agent/summary/SummarySection'
import { Button } from '../../components/ui/button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { ReadStatus } from '../memory-center/Controls'
import { Notebook } from '../memory-center/Notebooks'
import { useCenterRead } from '../memory-center/queries'
import { MEMORY_SETTINGS_SECTION } from '../memory-center/settings-route'
import { requestSettingsSection } from '../settings-link/openSettings'

/**
 * The Bot's own notebook, only when the server lists it for this person. Personal and team memories
 * are not kept per Bot, so they stay in Memories and this only says so and points there.
 */
export function BotMemorySection({ teamId, bot }: { teamId: string; bot: string }) {
  const userId = useCurrentUser()?.id ?? ''
  const owner = { teamId, userId }
  const targets = useCenterRead(owner, { op: 'targets' }, Boolean(userId))
  const target = targets.data?.targets.find((row) => row.scope === 'bot' && row.sessionId === bot)

  return (
    <SummarySection title={t('Memory')}>
      <div className="space-y-3 text-[13px]">
        {(targets.isError || !targets.data) && <ReadStatus query={targets} />}
        {target && (
          <Notebook
            key={JSON.stringify([userId, teamId, bot])}
            inset
            owner={owner}
            filter=""
            target={target}
            failed={targets.isError}
          />
        )}
        {targets.isSuccess && !target && (
          <p className="text-secondary">{t('This Bot has no notebook you can open here.')}</p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-control/60 pt-3">
          <p className="min-w-0 flex-1 basis-52 text-xs text-tertiary">
            {t('Your memories and the team’s are not kept per Bot. They are in Memories.')}
          </p>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => requestSettingsSection(MEMORY_SETTINGS_SECTION)}
          >
            {t('Open Memories')}
          </Button>
        </div>
      </div>
    </SummarySection>
  )
}

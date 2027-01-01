import { t } from '../../i18n'
import { LoadFailed, SectionHeader } from '../../views/settings/shared'
import { BriefSettings } from '../berga/BriefSettings'
import { useBergaEnabled } from '../berga/queries'
import { useBrief } from '../berga/useBrief'
import { NoticeSilenceRow } from '../notice-silence/NoticeSilenceRow'
import { useNoticeSilence } from '../notice-silence/useNoticeSilence'

function BergaNotices({ teamId, userId }: { teamId: string; userId: string }) {
  const { brief, write } = useBrief({ teamId, userId }, true)

  return (
    <>
      {brief.isPending && <p className="text-[13px] text-tertiary">{t('Loading…')}</p>}
      {brief.isError && (
        <LoadFailed
          message={t('Could not load your notices.')}
          onRetry={() => void brief.refetch()}
        />
      )}
      {brief.data && (
        <BriefSettings
          brief={brief.data}
          pending={write.isPending}
          onChange={(prefs) => write.mutate({ kind: 'prefs', prefs })}
          onUndoRule={(id) => write.mutate({ kind: 'undoRule', id })}
        />
      )}
    </>
  )
}

/** Settings → Notices and focus: do not disturb, then what Berga tells the person and when. */
export function NoticesSection({ teamId, userId }: { teamId: string | undefined; userId: string }) {
  const berga = useBergaEnabled(teamId)
  const silence = useNoticeSilence()

  return (
    <div>
      <SectionHeader
        title={t('Notices and focus')}
        description={
          berga && !silence.data?.supported
            ? t('When Berga tells you something, and when it waits.')
            : t('Choose when Mexerica alerts you.')
        }
      />
      <NoticeSilenceRow />
      {teamId && berga && <BergaNotices teamId={teamId} userId={userId} />}
    </div>
  )
}

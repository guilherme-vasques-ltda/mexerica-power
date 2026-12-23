import { Megaphone, X } from 'lucide-react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { closeTeamNotice, useClosedTeamNotice, useTeamNotice } from './useTeamNotice'

/** The team's notice, once per window, under its top bar. Plain text, never cut and never scrolled. */
export function TeamNoticeBar({ teamId }: { teamId: string }) {
  const notice = useTeamNotice(teamId).data?.notice
  const closed = useClosedTeamNotice(teamId)
  const shown = notice && notice.revision !== closed ? notice : null

  return (
    <div role="status" aria-label={t('Team notice')}>
      {shown && (
        <div className="flex items-start gap-2 border-b border-line-control bg-surface-muted px-3.5 py-1.5">
          <Megaphone aria-hidden className="mt-1 size-3.5 shrink-0 text-secondary" />
          <p
            dir="auto"
            className="min-w-0 flex-1 py-0.5 text-[12.5px] leading-[18px] text-main [overflow-wrap:anywhere]"
          >
            {shown.text}
          </p>
          <IconButton
            size="sm"
            label={t('Dismiss')}
            icon={<X aria-hidden />}
            onClick={() => closeTeamNotice(teamId, shown.revision)}
          />
        </div>
      )}
    </div>
  )
}

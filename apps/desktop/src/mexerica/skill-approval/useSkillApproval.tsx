// New team skill approval (MEP-1310): the Skills toolbar's button with the waiting count, and the
// page it opens in place of the Skills list.
import { queryOptions, useQuery } from '@tanstack/react-query'
import { ShieldCheck } from 'lucide-react'
import { useState } from 'react'

import { CountBadge } from '../../components/ui/count-badge'
import { t } from '../../i18n'
import { skillApprovalQueueKey as queueKey } from './query-keys'
import { SkillApprovalPage } from './SkillApprovalPage'

import type { TeamMember } from '../../types'
import type { ReactElement, ReactNode } from 'react'

const capabilityQuery = (teamId: string) =>
  queryOptions({
    queryKey: ['team', teamId, 'mexerica-skill-approval-capabilities'] as const,
    queryFn: () => window.api.mexericaSkillApprovalCapabilities(teamId),
    staleTime: 5 * 60 * 1000,
    retry: false,
  })

/**
 * The toolbar button and, once opened, the page that takes the Skills list's place. Both are
 * null when the server does not offer approval, so an old server shows nothing new.
 */
export function useSkillApproval(
  teamId: string,
  showButton: boolean,
  members: TeamMember[],
  onChanged: () => void,
): { button: ReactNode; page: ReactElement | null } {
  const offered = useQuery(capabilityQuery(teamId)).data ?? null
  const [open, setOpen] = useState(false)
  const queue = useQuery({
    queryKey: queueKey(teamId),
    queryFn: () => window.api.mexericaSkillApprovalQueue(teamId),
    enabled: offered !== null,
    retry: false,
  })

  if (offered === null) return { button: null, page: null }
  const waiting = queue.data?.pending.length ?? 0

  return {
    button: showButton && (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="relative h-7 px-2 flex items-center gap-1.5 rounded-md text-[12px] text-secondary hover:text-main hover:bg-state-hover"
        title={t('Choose how new team skills are added')}
      >
        <ShieldCheck className="w-3.5 h-3.5" strokeWidth={2} />
        <span>{t('Approval')}</span>
        {waiting > 0 && (
          <CountBadge count={waiting} label={t('{count} waiting', { count: String(waiting) })} />
        )}
      </button>
    ),
    page: open ? (
      <SkillApprovalPage
        teamId={teamId}
        offered={offered}
        queue={queue.data ?? null}
        members={members}
        onClose={() => setOpen(false)}
        onChanged={onChanged}
      />
    ) : null,
  }
}

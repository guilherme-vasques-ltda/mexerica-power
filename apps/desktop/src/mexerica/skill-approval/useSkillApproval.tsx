// Team skill approval (MEP-1310): the Skills toolbar's button with the waiting count, the
// "Waiting for approval" or "New version waiting" mark on the list, and the page the button
// opens in place of the list.
import { queryOptions, useQuery } from '@tanstack/react-query'
import { ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'

import { CountBadge } from '../../components/ui/count-badge'
import { t } from '../../i18n'
import { askedSkillApproval, SKILL_APPROVAL_ASKED } from './asked'
import { skillApprovalQueueKey as queueKey } from './query-keys'
import { SkillApprovalPage } from './SkillApprovalPage'

import type { TeamSkillSummary } from '../../api'
import type { Column } from '../../components/Table'
import type { TeamMember } from '../../types'
import type { ReactElement, ReactNode } from 'react'

const capabilityQuery = (teamId: string) =>
  queryOptions({
    queryKey: ['team', teamId, 'mexerica-skill-approval-capabilities'] as const,
    queryFn: () => window.api.mexericaSkillApprovalCapabilities(teamId),
    staleTime: 5 * 60 * 1000,
    retry: false,
  })

type Columns = Column<TeamSkillSummary>[]

/**
 * The toolbar button, the list's mark and, once opened, the page that takes the Skills list's
 * place. None of them shows when the server does not offer approval, so an old server shows
 * nothing new.
 */
export function useSkillApproval(
  teamId: string,
  showButton: boolean,
  members: TeamMember[],
  on: {
    /** A skill was approved or declined: the list changed. */
    changed: () => void
    /** Open a waiting skill's details on the list. */
    view: (name: string) => void
    /** The page opened or closed, for the frame to hide the list's search. */
    openChange?: (open: boolean) => void
  },
): { button: ReactNode; page: ReactElement | null; columns: (columns: Columns) => Columns } {
  const offered = useQuery(capabilityQuery(teamId)).data ?? null
  const [asked, setAsked] = useState(() => (showButton ? askedSkillApproval() : undefined))
  const [open, setOpenState] = useState(asked !== undefined)
  const queue = useQuery({
    queryKey: queueKey(teamId),
    queryFn: () => window.api.mexericaSkillApprovalQueue(teamId),
    enabled: offered !== null,
    retry: false,
  })
  const setOpen = (next: boolean) => {
    setOpenState(next)
    on.openChange?.(next)
  }

  const openedByRequest = asked !== undefined && offered !== null
  const { openChange } = on

  useEffect(() => {
    if (openedByRequest) openChange?.(true)
    // Once, when the queue asked for from a conversation first shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openedByRequest])

  useEffect(() => {
    if (!showButton) return
    const show = () => {
      setAsked(askedSkillApproval())
      setOpenState(true)
      openChange?.(true)
    }

    window.addEventListener(SKILL_APPROVAL_ASKED, show)

    return () => window.removeEventListener(SKILL_APPROVAL_ASKED, show)
  }, [showButton, openChange])

  if (offered === null) return { button: null, page: null, columns: (columns) => columns }
  const waiting = queue.data?.pending.length ?? 0
  const held = new Map(queue.data?.pending.map((skill) => [skill.name, skill.kind]))

  return {
    button: showButton && (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="relative h-7 px-2 flex items-center gap-1.5 rounded-md text-[12px] text-secondary hover:text-main hover:bg-state-hover"
        title={t('Choose how team skills are added and changed')}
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
        queue={{
          data: queue.data ?? null,
          failed: queue.isError,
          retry: () => void queue.refetch(),
        }}
        members={members}
        initial={asked}
        onClose={() => setOpen(false)}
        onChanged={on.changed}
        onView={(name) => {
          setOpen(false)
          on.view(name)
        }}
      />
    ) : null,
    columns: (columns) =>
      !showButton || held.size === 0
        ? columns
        : columns.map((column) =>
            column.key !== 'name'
              ? column
              : {
                  ...column,
                  render: (row: TeamSkillSummary) => (
                    <>
                      {column.render(row)}
                      {held.has(row.name) && (
                        <span className="mt-1 inline-flex rounded-full bg-status-warning/10 px-1.5 py-0.5 text-[11px]">
                          {held.get(row.name) === 'edit'
                            ? t('New version waiting')
                            : t('Waiting for approval')}
                        </span>
                      )}
                    </>
                  ),
                },
          ),
  }
}

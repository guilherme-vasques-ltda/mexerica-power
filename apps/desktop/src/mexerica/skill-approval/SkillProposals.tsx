// What an Agent proposed changing in team skills from this conversation (MEP-2643): each skill
// with who proposed it and the sentences before and after. Deciding stays in the approval queue.
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { requestSettingsSection } from '../settings-link/openSettings'
import { SkillInstructionsCompare } from '../skill-links/SkillInstructionsCompare'

import { askSkillApproval } from './asked'
import { addedBy } from './addedBy'

import type { SkillProposal } from './contract'

const proposalsKey = (teamId: string, sessionId: string) =>
  [...queryKeys.team(teamId), 'mexerica-skill-proposals', sessionId] as const

export function SkillProposals({
  visible,
  tab,
  teamId,
  responseRevision,
}: {
  visible: boolean
  tab: { sessionId: string; unsaved?: unknown; slackThread?: unknown }
  teamId: string | null | undefined
  /** Changes when the Agent answers, which is when it may have proposed something. */
  responseRevision: string
}) {
  if (!visible || !teamId || tab.unsaved || tab.slackThread) return null

  return (
    <Proposals
      key={`${teamId}:${tab.sessionId}`}
      teamId={teamId}
      sessionId={tab.sessionId}
      responseRevision={responseRevision}
    />
  )
}

function Proposals({
  teamId,
  sessionId,
  responseRevision,
}: {
  teamId: string
  sessionId: string
  responseRevision: string
}) {
  const proposals = useQuery(
    {
      queryKey: proposalsKey(teamId, sessionId),
      queryFn: () => window.api.mexericaSkillProposals(teamId, sessionId),
      retry: false,
      // While one waits, notice a decision or a changed base made elsewhere.
      refetchInterval: (query) => (query.state.data?.length ? 30_000 : false),
    },
    queryClient,
  )
  const members = useQuery(
    {
      queryKey: [...queryKeys.team(teamId), 'members'] as const,
      queryFn: () => window.api.atlasListTeamMembers(teamId),
      enabled: Boolean(proposals.data?.length),
    },
    queryClient,
  )
  const answered = useRef(responseRevision)

  useEffect(() => {
    if (answered.current === responseRevision) return
    answered.current = responseRevision
    void queryClient.invalidateQueries({ queryKey: proposalsKey(teamId, sessionId) })
  }, [responseRevision, teamId, sessionId])

  if (!proposals.data?.length) return null

  return (
    <section className="space-y-2 rounded-xl border border-line-control bg-surface-muted p-3">
      <h3 className="text-[13px] font-medium text-main">
        {t('Proposed changes to skills: {count}', { count: String(proposals.data.length) })}
      </h3>
      {proposals.data.map((proposal) => (
        <Proposal
          key={proposal.name}
          proposal={proposal}
          author={addedBy({ ...proposal, kind: 'edit' }, members.data ?? [])}
          onCheckAgain={() => void proposals.refetch()}
        />
      ))}
      <p className="text-[12px] text-tertiary">
        {t('Changing this text does not give access to any service or send anything.')}
      </p>
    </section>
  )
}

function Proposal({
  proposal,
  author,
  onCheckAgain,
}: {
  proposal: SkillProposal
  author: string
  onCheckAgain: () => void
}) {
  // The version the person is looking at; another one is never swapped in silently.
  const [seen, setSeen] = useState<string>()
  const open = seen !== undefined
  const stale = open && seen !== proposal.revision
  const skillFile = `skills/${proposal.name}/SKILL.md`
  const others = proposal.changes
    .filter((file) => file.key !== skillFile)
    .map((file) => file.key.replace(`skills/${proposal.name}/`, ''))

  return (
    <div className="rounded-lg border border-line-control bg-surface-raised">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2 text-start"
        onClick={() => {
          setSeen(open ? undefined : proposal.revision)
          if (!open) onCheckAgain()
        }}
      >
        <ChevronRight
          aria-hidden
          className={open ? 'size-3.5 rotate-90' : 'size-3.5 rtl:-scale-x-100'}
        />
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-medium text-main">{proposal.name}</span>
          <span className="block text-[12px] text-tertiary">{author}</span>
        </span>
      </button>
      {open && (
        <div className="space-y-2 px-3 pb-3">
          {stale ? (
            <div role="status" className="space-y-2 text-xs text-secondary">
              <p>{t('This changed since you opened it. Check it again.')}</p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setSeen(proposal.revision)}
              >
                {t('Check again')}
              </Button>
            </div>
          ) : (
            <>
              {proposal.instructions ? (
                <SkillInstructionsCompare
                  instructions={{
                    current: proposal.instructions.current,
                    incoming: proposal.instructions.proposed,
                    original: null,
                  }}
                  titles={{ current: t('Current'), incoming: t('Proposed') }}
                />
              ) : (
                <p className="text-xs text-secondary">
                  {t('The instructions cannot be shown here. Review them in Skills.')}
                </p>
              )}
              {others.length > 0 && (
                <p className="text-xs text-secondary">
                  {t('Also changes: {files}', { files: others.join(', ') })}
                </p>
              )}
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  askSkillApproval({ name: proposal.name, revision: proposal.revision })
                  requestSettingsSection('workspace.skills')
                }}
              >
                {t('Review in Skills')}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

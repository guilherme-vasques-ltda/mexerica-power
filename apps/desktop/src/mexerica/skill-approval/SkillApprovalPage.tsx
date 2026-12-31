// The page Skills › Team › Approval opens (MEP-1310): the team's policy for new skills and
// members' changes, and what waits for an administrator, one at a time.
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { PageCrumbs } from '../shell/PageCrumbs'
import { skillApprovalQueueKey as queueKey } from './query-keys'
import { WaitingSkills } from './WaitingSkills'

import type { AskedSkill } from './asked'
import type { SkillApprovalQueue, SkillPolicy } from './contract'
import type { TeamMember } from '../../types'

const POLICY_TEXT: Record<SkillPolicy, { label: string; help: string }> = {
  allow: {
    label: t('Allow|skillPolicy'),
    help: t('New skills work right away, as they always have.'),
  },
  require_approval: {
    label: t('Ask for approval'),
    help: t(
      'New skills, and members’ changes to existing ones, wait here and only work once an administrator approves them.',
    ),
  },
  block: {
    label: t('Block|skillPolicy'),
    help: t(
      'No one can add a new skill to the team, and only an administrator can change existing ones.',
    ),
  },
}

const SKELETON = 'animate-pulse rounded bg-surface-muted motion-reduce:animate-none'

export type QueueState = {
  data: SkillApprovalQueue | null
  failed: boolean
  retry: () => void
}

export function SkillApprovalPage({
  teamId,
  offered,
  queue,
  initial,
  members,
  onClose,
  onChanged,
  onView,
}: {
  /** The skill and version to show first, as asked from a conversation. */
  initial?: AskedSkill
  teamId: string
  offered: SkillPolicy[]
  queue: QueueState
  members: TeamMember[]
  onClose: () => void
  onChanged: () => void
  onView: (name: string) => void
}) {
  const client = useQueryClient()
  const reload = () => client.invalidateQueries({ queryKey: queueKey(teamId) })
  const { data } = queue

  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
      <div className="mx-auto w-full max-w-[640px] px-6 pt-6 pb-10">
        <PageCrumbs home={t('Skills')} onHome={onClose} trail={[{ label: t('Approval') }]} />
        <h1 className="text-[18px] font-semibold text-main">{t('Approval of team skills')}</h1>
        <p id="skill-policy-label" className="mt-1 text-[13px] text-secondary">
          {t('Choose what happens when someone, or a Bot, adds or changes a team skill.')}
        </p>
        {queue.failed && !data && (
          <div role="status" className="mt-4 space-y-2">
            <p className="text-[13px] text-secondary">
              {t('The waiting skills could not be loaded.')}
            </p>
            <Button type="button" size="sm" variant="secondary" onClick={queue.retry}>
              {t('Try again')}
            </Button>
          </div>
        )}
        {!queue.failed && !data && <ApprovalSkeleton />}
        {data && (
          <>
            <PolicyChoice teamId={teamId} offered={offered} queue={data} onSaved={reload} />
            <h2 className="mt-8 text-[14px] font-semibold text-main">
              {t('Waiting for approval')}
            </h2>
            <WaitingSkills
              key={initial ? `${initial.name}:${initial.revision}` : 'queue'}
              teamId={teamId}
              initial={initial}
              queue={data}
              members={members}
              onView={onView}
              onFailed={() => void reload()}
              onDecided={() => {
                void reload()
                onChanged()
              }}
            />
          </>
        )}
      </div>
    </div>
  )
}

function PolicyChoice({
  teamId,
  offered,
  queue,
  onSaved,
}: {
  teamId: string
  offered: SkillPolicy[]
  queue: SkillApprovalQueue
  onSaved: () => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  const choose = async (policy: SkillPolicy) => {
    setSaving(true)
    try {
      await window.api.mexericaSkillApprovalPolicy(teamId, policy)
      await onSaved()
    } catch (err) {
      toast.apiError(t('Could not save the setting'), err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <RadioGroup
        value={queue.policy}
        disabled={!queue.canDecide || saving}
        onValueChange={(next: string) => {
          const policy = offered.find((item) => item === next)

          if (policy && policy !== queue.policy) void choose(policy)
        }}
        aria-labelledby="skill-policy-label"
        className="mt-4 flex flex-col gap-2"
      >
        {offered.map((policy) => (
          <Radio.Root
            key={policy}
            value={policy}
            className={clsx(
              'flex items-start gap-3 rounded-xl border px-3 py-2.5 text-left outline-none transition-colors',
              'focus-visible:ring-2 focus-visible:ring-line-focus data-[disabled]:cursor-not-allowed',
              policy === queue.policy
                ? 'border-action-primary bg-state-selected'
                : 'border-line-control hover:bg-state-hover data-[disabled]:bg-surface-sunken data-[disabled]:hover:bg-surface-sunken',
            )}
          >
            <span className="min-w-0 space-y-0.5">
              <span className="block text-[13px] font-medium text-primary">
                {POLICY_TEXT[policy].label}
              </span>
              <span className="block text-[12px] leading-snug text-secondary">
                {POLICY_TEXT[policy].help}
              </span>
            </span>
          </Radio.Root>
        ))}
      </RadioGroup>
      {!queue.canDecide && (
        <p className="mt-2 text-[12px] text-tertiary">
          {t('Only an administrator can change this or approve skills.')}
        </p>
      )}
    </>
  )
}

/** The three choices and the waiting skill's shape while they load, so the page does not jump. */
function ApprovalSkeleton() {
  return (
    <div aria-busy="true" aria-label={t('Loading…')} className="mt-4">
      <div className="flex flex-col gap-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="space-y-1.5 rounded-xl border border-line-control px-3 py-3">
            <div className={`h-3.5 w-24 ${SKELETON}`} />
            <div className={`h-3 w-72 ${SKELETON}`} />
          </div>
        ))}
      </div>
      <div className={`mt-8 h-4 w-40 ${SKELETON}`} />
      <div className="mt-3 space-y-2">
        <div className={`h-3.5 w-32 ${SKELETON}`} />
        <div className={`h-3 w-56 ${SKELETON}`} />
        <div className={`h-16 w-full ${SKELETON}`} />
      </div>
    </div>
  )
}

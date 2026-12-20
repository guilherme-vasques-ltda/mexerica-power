// The page Skills › Team › Approval opens (MEP-1310): the team's policy for new skills and the
// skills waiting for an administrator, one at a time.
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { SkillFileList } from '../../views/skills/SkillFilesReview'
import { PageCrumbs } from '../shell/PageCrumbs'
import { skillApprovalQueueKey as queueKey } from './query-keys'

import type { PendingSkill, SkillApprovalQueue, SkillPolicy } from './contract'
import type { TeamMember } from '../../types'

const POLICY_TEXT: Record<SkillPolicy, { label: string; help: string }> = {
  allow: {
    label: t('Allow|skillPolicy'),
    help: t('New skills work right away, as they always have.'),
  },
  require_approval: {
    label: t('Ask for approval'),
    help: t('New skills wait here and do not run until an administrator approves them.'),
  },
  block: {
    label: t('Block|skillPolicy'),
    help: t('No one can add a new skill to the team. Changes to existing skills still work.'),
  },
}

export function SkillApprovalPage({
  teamId,
  offered,
  queue,
  members,
  onClose,
  onChanged,
}: {
  teamId: string
  offered: SkillPolicy[]
  queue: SkillApprovalQueue | null
  members: TeamMember[]
  onClose: () => void
  onChanged: () => void
}) {
  const client = useQueryClient()
  const [saving, setSaving] = useState(false)
  const reload = () => client.invalidateQueries({ queryKey: queueKey(teamId) })
  const choose = async (policy: SkillPolicy) => {
    setSaving(true)
    try {
      await window.api.mexericaSkillApprovalPolicy(teamId, policy)
      await reload()
    } catch (err) {
      toast.apiError(t('Could not save the setting'), err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
      <div className="mx-auto w-full max-w-[640px] px-6 pt-6 pb-10">
        <PageCrumbs home={t('Skills')} onHome={onClose} trail={[{ label: t('Approval') }]} />
        <h1 className="text-[17px] font-semibold text-main">{t('New team skills')}</h1>
        <p id="skill-policy-label" className="mt-1 text-[13px] text-secondary">
          {t('Choose what happens when someone, or a Bot, adds a new skill to the team.')}
        </p>
        {queue && (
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
                  'flex items-start gap-3 rounded-lg border px-3 py-2.5 text-left outline-none transition-colors',
                  'focus-visible:ring-2 focus-visible:ring-line-focus data-[disabled]:cursor-default',
                  policy === queue.policy
                    ? 'border-action-primary bg-state-selected'
                    : 'border-line-control hover:bg-state-hover',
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
        )}
        {queue && !queue.canDecide && (
          <p className="mt-2 text-[12px] text-tertiary">
            {t('Only an administrator can change this or approve skills.')}
          </p>
        )}
        <h2 className="mt-8 text-[14px] font-semibold text-main">{t('Waiting for approval')}</h2>
        {queue && (
          <WaitingSkills
            teamId={teamId}
            queue={queue}
            members={members}
            onDecided={() => {
              void reload()
              onChanged()
            }}
          />
        )}
      </div>
    </div>
  )
}

function WaitingSkills({
  teamId,
  queue,
  members,
  onDecided,
}: {
  teamId: string
  queue: SkillApprovalQueue
  members: TeamMember[]
  onDecided: () => void
}) {
  const [index, setIndex] = useState(0)
  const [declining, setDeclining] = useState(false)
  const [busy, setBusy] = useState(false)
  const total = queue.pending.length
  const at = Math.min(index, Math.max(total - 1, 0))
  const skill = queue.pending[at]

  if (!skill) return <p className="mt-2 text-[13px] text-tertiary">{t('No skills are waiting.')}</p>

  const decide = async (decision: 'approve' | 'decline') => {
    await window.api.mexericaSkillApprovalDecide(teamId, decision, skill.name, skill.revision)
    toast.success(
      decision === 'approve'
        ? t('{name} approved', { name: skill.name })
        : t('{name} declined and removed', { name: skill.name }),
    )
    onDecided()
  }
  const approve = async () => {
    setBusy(true)
    try {
      await decide('approve')
    } catch (err) {
      toast.apiError(t('Could not approve the skill'), err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-2 rounded-lg border border-line-control px-4 py-3">
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate text-[13px] font-medium text-main">{skill.name}</h3>
        {total > 1 && (
          <div className="flex items-center gap-1 text-[12px] text-tertiary tabular-nums">
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t('Previous')}
              disabled={at === 0}
              onClick={() => setIndex(at - 1)}
            >
              <ChevronLeft className="h-3.5 w-3.5" strokeWidth={2} />
            </Button>
            <span>{t('{index} of {count}', { index: String(at + 1), count: String(total) })}</span>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t('Next')}
              disabled={at >= total - 1}
              onClick={() => setIndex(at + 1)}
            >
              <ChevronRight className="h-3.5 w-3.5" strokeWidth={2} />
            </Button>
          </div>
        )}
      </div>
      <p className="mt-0.5 text-[12px] text-tertiary">{addedBy(skill, members)}</p>
      <div className="mt-3 max-h-56 overflow-auto scrollbar-thin">
        <SkillFileList
          files={skill.files.map((file) => ({
            relPath: file.key.replace(`skills/${skill.name}/`, ''),
          }))}
        />
      </div>
      {queue.canDecide ? (
        <div className="mt-3 flex justify-end gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => setDeclining(true)}
          >
            {t('Decline')}
          </Button>
          <Button type="button" size="sm" disabled={busy} onClick={() => void approve()}>
            {t('Approve')}
          </Button>
        </div>
      ) : (
        <p className="mt-3 text-[12px] text-tertiary">{t('An administrator decides.')}</p>
      )}
      <AppAlertDialog
        open={declining}
        title={t('Decline {name}?', { name: skill.name })}
        description={t('The skill and its files are removed from the team. This cannot be undone.')}
        confirmLabel={t('Decline')}
        destructive
        onConfirm={() => decide('decline')}
        onClose={() => setDeclining(false)}
      />
    </section>
  )
}

function addedBy(skill: PendingSkill, members: TeamMember[]): string {
  const name =
    members.find((member) => member.id === skill.requestedBy)?.name ?? t('a former member')
  const when = skill.requestedAt
    ? new Date(skill.requestedAt).toLocaleString(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : ''

  return skill.byBot
    ? t('Added by a Bot for {name} · {when}', { name, when })
    : t('Added by {name} · {when}', { name, when })
}

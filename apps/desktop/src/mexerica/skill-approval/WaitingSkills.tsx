// The skills waiting for an administrator (MEP-1310), one at a time with "1 of N".
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { SkillFileList } from '../../views/skills/SkillFilesReview'

import type { PendingSkill, SkillApprovalQueue } from './contract'
import type { TeamMember } from '../../types'

export function WaitingSkills({
  teamId,
  queue,
  members,
  onView,
  onFailed,
  onDecided,
}: {
  teamId: string
  queue: SkillApprovalQueue
  members: TeamMember[]
  onView: (name: string) => void
  /** A decision failed, perhaps because the skill changed: read the queue again. */
  onFailed: () => void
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
    try {
      await window.api.mexericaSkillApprovalDecide(teamId, decision, skill.name, skill.revision)
    } catch (err) {
      onFailed()
      throw err
    }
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
    <section className="mt-3">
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
      <div className="mt-3 flex items-center gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={() => onView(skill.name)}>
          {t('View the skill')}
        </Button>
        <span className="flex-1" />
        {queue.canDecide ? (
          <>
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
          </>
        ) : (
          <p className="text-[12px] text-tertiary">{t('An administrator decides.')}</p>
        )}
      </div>
      <AppAlertDialog
        open={declining}
        title={t('Decline {name}?', { name: skill.name })}
        description={t('The skill and its files are deleted. This cannot be undone.')}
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

// The skills waiting for an administrator (MEP-1310), one at a time with "1 of N": a new skill,
// or a new version of an approved one with what it adds, changes and removes.
import clsx from 'clsx'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { FileStatusIcon } from '../../views/github-repo/FileStatusIcon'
import { SkillFileList } from '../../views/skills/SkillFilesReview'

import type { PendingSkill, SkillApprovalQueue, SkillFileChange } from './contract'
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
    const edit = skill.kind === 'edit'

    toast.success(
      decision === 'approve'
        ? edit
          ? t('New version of {name} approved', { name: skill.name })
          : t('{name} approved', { name: skill.name })
        : edit
          ? t('New version of {name} declined', { name: skill.name })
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
        {skill.kind === 'edit' && (
          <span className="shrink-0 rounded-full bg-status-warning/10 px-1.5 py-0.5 text-[11px] text-secondary">
            {t('New version')}
          </span>
        )}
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
        {skill.kind === 'edit' && skill.changes.length > 0 ? (
          <ChangedFiles name={skill.name} changes={skill.changes} />
        ) : (
          <SkillFileList
            files={skill.files.map((file) => ({
              relPath: file.key.replace(`skills/${skill.name}/`, ''),
            }))}
          />
        )}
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
        description={
          skill.kind === 'edit'
            ? t('The new version is discarded. The approved version keeps working.')
            : t('The skill and its files are deleted. This cannot be undone.')
        }
        confirmLabel={t('Decline')}
        destructive
        onConfirm={() => decide('decline')}
        onClose={() => setDeclining(false)}
      />
    </section>
  )
}

const CHANGE_LABEL: Record<SkillFileChange['change'], string> = {
  added: t('Added|skillFile'),
  changed: t('Changed|skillFile'),
  removed: t('Removed|skillFile'),
}
const CHANGE_STATUS = { added: 'added', changed: 'modified', removed: 'removed' } as const

/** The files a new version touches, each with what it does to the file. */
function ChangedFiles({ name, changes }: { name: string; changes: SkillFileChange[] }) {
  return (
    <ul className="rounded-md border border-line-control px-2 py-1.5 font-mono text-[11.5px]">
      {changes.map((file) => (
        <li key={file.key} className="flex items-center gap-1.5" title={CHANGE_LABEL[file.change]}>
          <FileStatusIcon status={CHANGE_STATUS[file.change]} />
          <span className="sr-only">{CHANGE_LABEL[file.change]}</span>
          <span
            className={clsx(
              'min-w-0 truncate',
              file.change === 'removed' && 'line-through text-tertiary',
            )}
          >
            {file.key.replace(`skills/${name}/`, '')}
          </span>
        </li>
      ))}
    </ul>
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

  if (skill.kind === 'edit')
    return skill.byBot
      ? t('Changed by a Bot for {name} · {when}', { name, when })
      : t('Changed by {name} · {when}', { name, when })

  return skill.byBot
    ? t('Added by a Bot for {name} · {when}', { name, when })
    : t('Added by {name} · {when}', { name, when })
}

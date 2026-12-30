import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { changedFileRows } from '../../views/skills/githubSkillUpdates'
import { skillProblemText } from '../skill-problem'
import { useSkillRun } from '../use-skill-run'

import { SkillInstructionsCompare } from './SkillInstructionsCompare'

import type { GithubSkillUpdate, SkillScope } from '../../api'
import type { SkillLink, SkillLinkUpdate } from './contract'

export function ChangedFiles({
  changes,
  executables,
}: Pick<SkillLinkUpdate, 'changes' | 'executables'>) {
  const rows = changedFileRows(changes)

  return (
    <div className="max-h-32 overflow-auto rounded-md border border-line-control px-2 py-1 font-mono text-[11px] text-secondary">
      {rows.map((row) => (
        <div key={row} className={executables.includes(row.slice(2)) ? 'text-status-warning' : ''}>
          {row}
        </div>
      ))}
    </div>
  )
}

const impactText = {
  personal: () => t('This updates only your personal skill in this team.'),
  team: () => t('After approval, if required, this updates the shared skill in this team.'),
  'same-name-team': () =>
    t(
      'This updates your personal copy. Agents that load the team skill of the same name keep using the team version.',
    ),
  builtin: () => t('An included skill has this name. Where it is available, it keeps priority.'),
  unknown: () => t('Could not confirm where the new skill will be used.'),
}

/** Review the GitHub version of one skill, then update to exactly what was reviewed. */
export function Review({
  teamId,
  scope,
  link,
  onDone,
}: {
  teamId: string
  scope: SkillScope
  link: SkillLink
  onDone: () => void
}) {
  const [report, setReport] = useState<GithubSkillUpdate | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [kept, setKept] = useState(Boolean(link.skippedCommit))
  const [failed, setFailed] = useState(false)
  const { pending, run } = useSkillRun(() => {
    setConfirmed(false)
    setReport(null)
    setFailed(true)
  })

  const check = () =>
    run(t('Could not check for updates'), async () => {
      const { updates } = await api.teamSkillsGithubUpdates(teamId, scope, link.name)

      setReport(updates.find((update) => update.name === link.name) ?? null)
      setKept(false)
      setFailed(false)
      setConfirmed(false)
    })
  const apply = (latest: string) =>
    run(
      t('Could not update the skills'),
      async () => {
        const { updated } = await api.teamSkillsGithubUpdate(
          teamId,
          {
            names: [link.name],
            overwriteEdited: report?.edited ? [link.name] : [],
            commits: { [link.name]: latest },
            reviewed: report?.reviewKey ? { [link.name]: report.reviewKey } : undefined,
          },
          scope,
        )

        toast.success(
          updated[0]?.pendingApproval
            ? t('Awaiting approval')
            : t('Updated {name}', { name: link.name }),
        )
        onDone()
      },
      true,
    )

  const keep = (latest: string) =>
    run(t('Could not save'), async () => {
      await window.api.mexericaSkillLinkSkip(teamId, link.name, latest, scope)

      setConfirmed(false)
      setReport(null)
      setKept(true)
      onDone()
    })

  if (!report)
    return (
      <div className="flex flex-wrap items-center gap-2">
        {kept && (
          <span role="status" className="text-xs text-secondary">
            {t('Your version was kept.')}
          </span>
        )}
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() => void check()}
        >
          {pending
            ? t('Checking for updates...')
            : kept || failed
              ? t('Review again')
              : t('Review skill update')}
        </Button>
      </div>
    )
  if (report.status !== 'update_available' || !report.latestCommit)
    return (
      <p className="text-[12px] text-tertiary">
        {report.status === 'source_missing' ? t('Source folder no longer exists') : t('Up to date')}
      </p>
    )
  const latest = report.latestCommit
  const scripts = link.update?.latestCommit === latest ? link.update.executables : []

  return (
    <div className="flex flex-col gap-2">
      <ChangedFiles changes={report.changes} executables={scripts} />
      {report.impact && (
        <p className="border-s-2 border-line-brand ps-2 text-xs text-secondary">
          {impactText[report.impact]()}
        </p>
      )}
      {report.instructions && <SkillInstructionsCompare instructions={report.instructions} />}
      {report.instructions === null && (
        <p className="text-xs text-secondary">
          {t('The instructions could not be compared. Your version stays available.')}
        </p>
      )}
      {report.problem && (
        <p className="text-[12px] text-status-danger">
          {skillProblemText(report.problem.code, true)}
        </p>
      )}
      {scripts.length > 0 && (
        <p className="text-[12px] text-status-warning">
          {t('This version brings scripts. Nothing runs when it is installed.')}
        </p>
      )}
      {report.edited && !report.problem && report.instructions !== null && (
        <label className="flex items-start gap-2 text-[12px]">
          <Checkbox
            className="mt-0.5"
            checked={confirmed}
            disabled={pending}
            aria-label={t('Replace the edits made here')}
            onCheckedChange={setConfirmed}
          />
          <span>{t('Replace the edits made here')}</span>
        </label>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {report.reviewKey && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() => void keep(latest)}
          >
            {t('Keep my version')}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          disabled={
            pending ||
            Boolean(report.problem) ||
            report.instructions === null ||
            (report.edited && !confirmed)
          }
          onClick={() => void apply(latest)}
        >
          {t('Update to {commit}', { commit: latest.slice(0, 7) })}
        </Button>
      </div>
    </div>
  )
}

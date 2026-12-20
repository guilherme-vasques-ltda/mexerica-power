import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { skillProblemText } from '../skill-problem'

import type { GithubSkillUpdate, SkillScope } from '../../api'
import type { SkillLink, SkillLinkUpdate } from './contract'

export function ChangedFiles({
  changes,
  executables,
}: Pick<SkillLinkUpdate, 'changes' | 'executables'>) {
  const rows = [
    ...changes.added.map((f) => `+ ${f}`),
    ...changes.changed.map((f) => `~ ${f}`),
    ...changes.removed.map((f) => `- ${f}`),
  ]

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
  const [pending, setPending] = useState(false)

  const run = async (title: string, action: () => Promise<void>, updating = false) => {
    setPending(true)
    try {
      await action()
    } catch (err) {
      toast.apiError(title, err, { safeDescription: (code) => skillProblemText(code, updating) })
    } finally {
      setPending(false)
    }
  }
  const check = () =>
    run(t('Could not check for updates'), async () => {
      const { updates } = await api.teamSkillsGithubUpdates(teamId, scope)

      setReport(updates.find((update) => update.name === link.name) ?? null)
      setConfirmed(false)
    })
  const apply = (latest: string) =>
    run(
      t('Could not update the skills'),
      async () => {
        await api.teamSkillsGithubUpdate(
          teamId,
          {
            names: [link.name],
            overwriteEdited: report?.edited ? [link.name] : [],
            commits: { [link.name]: latest },
          },
          scope,
        )
        toast.success(t('Updated {name}', { name: link.name }))
        onDone()
      },
      true,
    )

  if (!report)
    return (
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() => void check()}
      >
        {pending ? t('Checking for updates...') : t('Check now')}
      </Button>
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
      {report.edited && (
        <label className="flex items-start gap-2 text-[12px]">
          <Checkbox className="mt-0.5" checked={confirmed} onCheckedChange={setConfirmed} />
          <span>{t('Replace the edits made here')}</span>
        </label>
      )}
      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          disabled={pending || Boolean(report.problem) || (report.edited && !confirmed)}
          onClick={() => void apply(latest)}
        >
          {t('Update to {commit}', { commit: latest.slice(0, 7) })}
        </Button>
      </div>
    </div>
  )
}

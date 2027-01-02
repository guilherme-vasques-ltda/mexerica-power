import clsx from 'clsx'

import { canInstall, verdictOf } from '../../../shared/mexerica/skill-verdict.ts'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { formatBytes } from '../../grafana/format'
import { t } from '../../i18n'
import { skillPreviewTitle, skillProblemText } from '../../mexerica/skill-problem'
import { SkillVerdictCard, SkillVerdictLine } from '../../mexerica/skill-verdict/SkillVerdictCard'

import { MAX_INSTALL_NAMES, previewSourceLabel } from './githubSkillInstall'
import { SkillPicker } from './SkillPicker'

import type { SkillPickerItem } from './SkillPicker'
import type { GithubSkillCandidate, GithubSkillPreview } from '../../api'

/** Why a candidate cannot be installed, or which of its links stay behind. */
function candidateDetail(skill: GithubSkillCandidate) {
  const verdict = verdictOf(skill)

  if (verdict === 'attention' || verdict === 'refused') return <SkillVerdictLine skill={skill} />
  if (skill.problem)
    return (
      <span className={skill.problem.code === 'exists' ? 'text-secondary' : 'text-status-danger'}>
        {skillProblemText(skill.problem.code)}
      </span>
    )
  if (skill.skipped.length === 0) return null

  return <span>{t('Links not installed: {names}', { names: skill.skipped.join(', ') })}</span>
}

/** Every candidate as a picker row; one the backend would refuse, or past the limit, is shown disabled. */
function pickerItems(preview: GithubSkillPreview, selected: readonly string[]): SkillPickerItem[] {
  const full = selected.length >= MAX_INSTALL_NAMES

  return preview.skills.map((skill) => ({
    id: skill.name,
    title: skillPreviewTitle(skill.name, !canInstall(skill)),
    subtitle: [
      t('{count} files', { count: String(skill.fileCount) }),
      formatBytes(skill.totalBytes),
      canInstall(skill) ? skill.description : null,
    ]
      .filter(Boolean)
      .join(' · '),
    detail: candidateDetail(skill),
    disabled: !canInstall(skill) || (full && !selected.includes(skill.name)),
  }))
}

function PickerNotes({ full, truncated }: { full: boolean; truncated: boolean }) {
  return (
    <>
      {full && (
        <div className="py-1 text-[11px] text-tertiary">
          {t('Up to {count} skills can be installed at once.', {
            count: String(MAX_INSTALL_NAMES),
          })}
        </div>
      )}
      {truncated && (
        <div className="py-1 text-[11px] text-tertiary">
          {t('Only the first 100 skills are shown; paste a folder to narrow it down.')}
        </div>
      )}
    </>
  )
}

export function GithubSourceStep({
  teamId,
  source,
  pending,
  preview,
  selected,
  onSource,
  onFind,
  onChoose,
}: {
  teamId: string
  source: string
  pending: boolean
  preview: GithubSkillPreview | null
  selected: readonly string[]
  onSource: (value: string) => void
  onFind: () => void
  onChoose: (next: ReadonlySet<string>) => void
}) {
  const only = preview?.skills.length === 1 ? preview.skills[0] : undefined

  return (
    <>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (source.trim()) onFind()
        }}
      >
        <input
          className={clsx(fieldClass, 'h-8')}
          value={source}
          disabled={pending}
          placeholder="anthropics/skills"
          onChange={(event) => onSource(event.target.value)}
        />
        <Button type="submit" variant="secondary" size="sm" disabled={pending || !source.trim()}>
          {t('Find skills')}
        </Button>
      </form>
      {preview && (
        <div className="mt-3">
          <div className="py-1 text-[11px] text-tertiary">{previewSourceLabel(preview)}</div>
          {preview.skills.length === 0 ? (
            <div className="py-2 text-[12px] text-tertiary">
              {t('No skills found in this source')}
            </div>
          ) : only ? (
            <div className="mt-2">
              <div className="mb-2 text-[13px] font-medium text-main">
                {skillPreviewTitle(only.name, !canInstall(only))}
              </div>
              <SkillVerdictCard teamId={teamId} skill={only} />
            </div>
          ) : (
            <SkillPicker
              items={pickerItems(preview, selected)}
              selected={new Set(selected)}
              onChange={onChoose}
            />
          )}
          <PickerNotes full={selected.length >= MAX_INSTALL_NAMES} truncated={preview.truncated} />
        </div>
      )}
    </>
  )
}

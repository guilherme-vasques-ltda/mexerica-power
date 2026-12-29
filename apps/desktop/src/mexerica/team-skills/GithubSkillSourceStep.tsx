import clsx from 'clsx'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { formatBytes } from '../../grafana/format'
import { t } from '../../i18n'
import { skillPreviewTitle, skillProblemText } from '../skill-problem'
import { MAX_INSTALL_NAMES, previewSourceLabel } from '../../views/skills/githubSkillInstall'
import { SkillPicker } from '../../views/skills/SkillPicker'

import { requestedSkill } from './pastedSkillRequest'

import type { GithubSkillCandidate, GithubSkillPreview } from '../../api'
import type { SkillPickerItem } from '../../views/skills/SkillPicker'

/** Why a candidate cannot be installed, or which of its links stay behind. */
function candidateDetail(skill: GithubSkillCandidate) {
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
function pickerItems(
  preview: GithubSkillPreview,
  selected: readonly string[],
  name: string | null,
  ready: boolean,
): SkillPickerItem[] {
  const full = selected.length >= MAX_INSTALL_NAMES

  return preview.skills.map((skill) => ({
    id: skill.name,
    title: skillPreviewTitle(skill.name, skill.problem !== null),
    subtitle: [
      t('{count} files', { count: String(skill.fileCount) }),
      formatBytes(skill.totalBytes),
      skill.problem ? null : skill.description,
    ]
      .filter(Boolean)
      .join(' · '),
    detail: candidateDetail(skill),
    disabled:
      skill.problem !== null ||
      (full && !selected.includes(skill.name)) ||
      (name !== null && (!ready || skill.name !== name)),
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

export function GithubSkillSourceStep({
  source,
  pending,
  preview,
  selected,
  requested,
  onSource,
  onFind,
  onChoose,
}: {
  source: string
  pending: boolean
  preview: GithubSkillPreview | null
  selected: readonly string[]
  requested: string | null
  onSource: (value: string) => void
  onFind: () => void
  onChoose: (next: ReadonlySet<string>) => void
}) {
  const selection = preview && requested ? requestedSkill(preview, requested) : null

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
          {(selection === 'ambiguous' || selection === 'missing') && (
            <p role="status" className="mb-2 text-xs text-secondary">
              {selection === 'ambiguous'
                ? t('Could not confirm that skill. Paste its GitHub folder.')
                : t('The requested skill was not found.')}
            </p>
          )}
          {preview.skills.length === 0 ? (
            <div className="py-2 text-[12px] text-tertiary">
              {t('No skills found in this source')}
            </div>
          ) : (
            <SkillPicker
              items={pickerItems(preview, selected, requested, selection === 'ready')}
              selected={new Set(selected)}
              showSelectAll={requested === null}
              onChange={onChoose}
            />
          )}
          <PickerNotes full={selected.length >= MAX_INSTALL_NAMES} truncated={preview.truncated} />
        </div>
      )}
    </>
  )
}

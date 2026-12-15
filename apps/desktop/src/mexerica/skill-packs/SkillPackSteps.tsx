import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { formatBytes } from '../../grafana/format'
import { locale, t } from '../../i18n'
import { SkillPicker } from '../../views/skills/SkillPicker'
import { skillPreviewTitle, skillProblemText } from '../skill-problem'

import {
  installedVersion,
  MAX_PACK_NAMES as MAX_NAMES,
  packDescription,
  pendingUpdates,
  skillCategory,
  updatable,
} from './contract'

import type { SkillPack, SkillPackCandidate, SkillPackPreview, SkillPackUpdate } from './contract'
import type { SkillPickerItem } from '../../views/skills/SkillPicker'

const short = (sha: string | null) => (sha ? sha.slice(0, 7) : '')

/** Why a skill cannot be installed, or the scripts it brings. */
function candidateDetail(skill: SkillPackCandidate) {
  if (skill.problem)
    return (
      <span className={skill.problem.code === 'exists' ? 'text-secondary' : 'text-status-danger'}>
        {skillProblemText(skill.problem.code)}
      </span>
    )
  if (skill.executables.length === 0) return null

  return (
    <span className="text-status-warning">
      {t('Executable files: {files}', { files: skill.executables.join(', ') })}
    </span>
  )
}

function previewItems(preview: SkillPackPreview, selected: readonly string[]): SkillPickerItem[] {
  const full = selected.length >= MAX_NAMES

  return preview.skills.map((skill) => ({
    id: skill.name,
    title: skillPreviewTitle(skill.name, skill.problem !== null),
    subtitle: [
      skill.problem ? null : skillCategory(skill.path),
      formatBytes(skill.totalBytes),
      skill.problem ? null : skill.description,
    ]
      .filter(Boolean)
      .join(' · '),
    detail: candidateDetail(skill),
    disabled: skill.problem !== null || (full && !selected.includes(skill.name)),
  }))
}

export function InstallStep({
  preview,
  selected,
  onChoose,
}: {
  preview: SkillPackPreview
  selected: readonly string[]
  onChoose: (next: string[]) => void
}) {
  const scripts = preview.skills.some(
    (skill) => selected.includes(skill.name) && skill.executables.length > 0,
  )

  return (
    <div className="flex flex-col gap-2 text-[12px]">
      <div className="text-tertiary">
        {t('{repo} at version {version}', {
          repo: preview.repo,
          version: short(preview.commitSha),
        })}
      </div>
      <details>
        <summary className="cursor-pointer text-secondary">
          {t('License: {spdx}', { spdx: preview.license.spdx })}
        </summary>
        <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap text-[11px] text-tertiary">
          {preview.license.text ?? ''}
        </pre>
      </details>
      {!preview.license.matches && (
        <div className="text-status-danger">
          {t('The license in the source no longer matches {spdx}. Review it before installing.', {
            spdx: preview.license.spdx,
          })}
        </div>
      )}
      {scripts && (
        <div className="text-status-warning">
          {t(
            'Some chosen skills include scripts that can run later in a conversation. Nothing runs during the install.',
          )}
        </div>
      )}
      <SkillPicker
        items={previewItems(preview, selected)}
        selected={new Set(selected)}
        onChange={(next) => onChoose([...next].slice(0, MAX_NAMES))}
      />
    </div>
  )
}

function updateText(update: SkillPackUpdate): string {
  if (update.status === 'up_to_date') return t('Up to date')
  if (update.status === 'source_missing') return t('Source folder no longer exists')
  const { added, changed, removed } = update.changes

  return t('{added} added, {changed} changed, {removed} removed', {
    added: String(added.length),
    changed: String(changed.length),
    removed: String(removed.length),
  })
}

export function UpdatesStep({
  updates,
  selected,
  onChoose,
}: {
  updates: SkillPackUpdate[]
  selected: readonly string[]
  onChoose: (next: string[]) => void
}) {
  if (updates.every((update) => update.status === 'up_to_date'))
    return <div className="text-[12px] text-tertiary">{t('Everything is up to date')}</div>

  return (
    <div className="flex flex-col gap-1 text-[12px]">
      {updates.map((update) => {
        const { added, changed, removed } = update.changes
        const files = [
          ...added.map((f) => `+ ${f}`),
          ...changed.map((f) => `~ ${f}`),
          ...removed.map((f) => `- ${f}`),
        ]

        return (
          <label key={update.name} className="flex items-start gap-2 py-1.5">
            <Checkbox
              className="mt-0.5"
              disabled={
                !updatable(update) ||
                (selected.length >= MAX_NAMES && !selected.includes(update.name))
              }
              checked={updatable(update) && selected.includes(update.name)}
              onCheckedChange={(checked) =>
                onChoose(
                  checked
                    ? [...selected, update.name]
                    : selected.filter((name) => name !== update.name),
                )
              }
            />
            <span className="flex min-w-0 flex-col">
              <span className="text-main">
                {update.name}{' '}
                <span className="text-tertiary">
                  {short(update.installedCommit)} → {short(update.latestCommit)}
                </span>
              </span>
              {!update.problem && <span className="text-tertiary">{updateText(update)}</span>}
              {!update.problem && update.status === 'update_available' && files.length > 0 && (
                <span className="break-all font-mono text-[11px] text-tertiary">
                  {files.join('  ')}
                </span>
              )}
              {!update.problem && update.executables.length > 0 && (
                <span className="text-status-warning">
                  {t('New or changed scripts: {files}', { files: update.executables.join(', ') })}
                </span>
              )}
              {update.edited && (
                <span className="text-status-warning">
                  {t('Edited here; the pack no longer updates it')}
                </span>
              )}
              {update.problem && (
                <span className="text-status-danger">
                  {skillProblemText(update.problem.code, true)}
                </span>
              )}
            </span>
          </label>
        )
      })}
    </div>
  )
}

export function PackRow({
  pack,
  busy,
  disabled,
  onInstall,
  onUpdates,
  onRemove,
}: {
  pack: SkillPack
  busy: boolean
  disabled: boolean
  onInstall: () => void
  onUpdates: () => void
  onRemove: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const version = installedVersion(pack)
  const waiting = pendingUpdates(pack)

  return (
    <div className="flex flex-col gap-1 border-b border-line-control/60 py-3 text-[12px] last:border-b-0">
      <div className="text-[13px] text-main">{pack.title}</div>
      <div className="text-tertiary">
        {t('{repo} · by {publisher} · {spdx} license', {
          repo: pack.repo,
          publisher: pack.publisher,
          spdx: pack.license,
        })}
      </div>
      <div className="text-secondary">{packDescription(pack, locale)}</div>
      <div className="text-tertiary">
        {version
          ? t('{count} installed · version {version}', {
              count: String(pack.installed.length),
              version,
            })
          : t('Not installed')}
      </div>
      {waiting > 0 && (
        <div className="text-status-warning">
          {t('Update available for {count} skills', { count: String(waiting) })}
        </div>
      )}
      <div className="mt-1 flex gap-2">
        <Button size="sm" variant="secondary" disabled={busy || disabled} onClick={onInstall}>
          {t('Choose skills')}
        </Button>
        {version && (
          <>
            <Button size="sm" variant="secondary" disabled={busy || disabled} onClick={onUpdates}>
              {t('Check for updates')}
            </Button>
            {pack.canRemove !== false && (
              <Button
                size="sm"
                variant={confirming ? 'destructive' : 'ghost'}
                disabled={busy || disabled}
                onClick={() => {
                  if (!confirming) return setConfirming(true)
                  setConfirming(false)
                  onRemove()
                }}
              >
                {confirming ? t('Confirm removal') : t('Remove')}
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  )
}

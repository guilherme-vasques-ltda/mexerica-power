import { ChevronRight, Download, ExternalLink, FileCode2, Star } from 'lucide-react'

import { formatBytes } from '../../grafana/format'
import { t } from '../../i18n'
import { SkillVerdictCard } from '../skill-verdict/SkillVerdictCard'

import { compactCount } from './contract'

import type { DiscoverCategory, DiscoverPreview, DiscoverSkill } from './contract'

const CATEGORY_LABELS: Record<DiscoverCategory, () => string> = {
  popular: () => t('Popular'),
  engineering: () => t('Engineering'),
  design: () => t('Design'),
  documents: () => t('Documents'),
  research: () => t('Research'),
  browser: () => t('Browser'),
  video: () => t('Video'),
  marketing: () => t('Marketing'),
  data: () => t('Data'),
}

export function CategoryChips({
  categories,
  active,
  onPick,
}: {
  categories: DiscoverCategory[]
  active: string
  onPick: (key: DiscoverCategory) => void
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {categories.map((key) => (
        <button
          key={key}
          type="button"
          onClick={() => onPick(key)}
          className={
            key === active
              ? 'h-6 rounded-full bg-state-selected px-2.5 text-[12px] text-main'
              : 'h-6 rounded-full px-2.5 text-[12px] text-secondary hover:bg-state-hover hover:text-main'
          }
        >
          {CATEGORY_LABELS[key]()}
        </button>
      ))}
    </div>
  )
}

export function SkillCard({
  skill,
  disabled,
  onInstall,
}: {
  skill: DiscoverSkill
  disabled: boolean
  onInstall: () => void
}) {
  return (
    <div className="flex min-h-[132px] flex-col gap-1.5 rounded-lg border border-line-control p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-[13px] font-medium text-main">{skill.name}</div>
          <div className="truncate text-[11px] text-tertiary">{skill.repo}</div>
        </div>
        {skill.url && (
          <a
            href={skill.url}
            target="_blank"
            rel="noreferrer"
            className="text-tertiary hover:text-main"
            title={t('Open on skills.sh')}
          >
            <ExternalLink className="h-3.5 w-3.5" strokeWidth={2} />
          </a>
        )}
      </div>
      <p className="line-clamp-2 flex-1 text-[12px] text-secondary">
        {skill.description ?? t('No description')}
      </p>
      <div className="flex items-center gap-3 text-[11px] text-tertiary">
        <span className="flex items-center gap-1" title={t('Installs on skills.sh')}>
          <Download className="h-3 w-3" strokeWidth={2} />
          {compactCount(skill.installs)}
        </span>
        {skill.stars !== null && (
          <span className="flex items-center gap-1" title={t('Stars on GitHub')}>
            <Star className="h-3 w-3" strokeWidth={2} />
            {compactCount(skill.stars)}
          </span>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={onInstall}
          className="ml-auto h-6 rounded-md px-2 text-[12px] text-main hover:bg-state-hover disabled:text-tertiary"
        >
          {t('Install')}
        </button>
      </div>
    </div>
  )
}

/** What would come in, from the author's repository, before anything is written. */
export function PreviewStep({ teamId, preview }: { teamId: string; preview: DiscoverPreview }) {
  const scripts = new Set(preview.executables)

  return (
    <div className="pb-2 pt-1">
      <SkillVerdictCard teamId={teamId} skill={preview.skill} />
      <details className="group mt-4 text-[12px]">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 text-secondary [&::-webkit-details-marker]:hidden">
          <ChevronRight
            className="h-3.5 w-3.5 transition-transform group-open:rotate-90 motion-reduce:transition-none"
            strokeWidth={2}
          />
          <span className="font-medium">{t('See details')}</span>
          <span className="text-tertiary">{t('Source, version, license and files')}</span>
        </summary>
        <dl className="mt-3 grid grid-cols-[110px_1fr] gap-x-3 gap-y-1">
          <dt className="text-tertiary">{t('Repository')}</dt>
          <dd className="font-mono">{preview.repo}</dd>
          <dt className="text-tertiary">{t('Version')}</dt>
          <dd className="font-mono">{preview.commitSha.slice(0, 7)}</dd>
          <dt className="text-tertiary">{t('License')}</dt>
          <dd>{preview.license ?? t('No license file')}</dd>
          <dt className="text-tertiary">{t('Size')}</dt>
          <dd>
            {t('{count} files', { count: String(preview.skill.fileCount) })} ·{' '}
            {formatBytes(preview.skill.totalBytes)}
          </dd>
        </dl>
        <div className="mt-3 max-h-40 overflow-auto rounded-md border border-line-control px-2 py-1 font-mono text-[11px] text-secondary">
          {preview.files.map((file) => (
            <div
              key={file}
              className={scripts.has(file) ? 'flex items-center gap-1 text-status-warning' : ''}
            >
              {scripts.has(file) && <FileCode2 className="h-3 w-3" strokeWidth={2} />}
              {file}
            </div>
          ))}
        </div>
        {scripts.size > 0 && (
          <p className="mt-2 text-status-warning">
            {t('This skill brings scripts. Nothing runs when it is installed.')}
          </p>
        )}
      </details>
    </div>
  )
}

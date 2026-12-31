import { useMemo } from 'react'

import { t } from '../../i18n'
import { VersionDiff } from '../text-compare/VersionDiff'
import { compareTexts } from '../text-compare/wordDiff'
import { useTurnChangesColorBlind } from '../turn-changes/preference'

import type { GithubSkillUpdate } from '../../api'

const tones = {
  removed: { plain: 'bg-error/[0.09]', colorBlind: 'bg-diff-removed/[0.09]' },
  added: { plain: 'bg-success/[0.09]', colorBlind: 'bg-diff-added/[0.09]' },
}

/** Show the actual instructions, aligned through added and removed lines. */
export function SkillInstructionsCompare({
  instructions: { current, incoming, original },
  titles,
}: {
  instructions: NonNullable<GithubSkillUpdate['instructions']>
  /** The column names; a skill from GitHub compares the person's version with the new one. */
  titles?: { current: string; incoming: string }
}) {
  const tone = useTurnChangesColorBlind() ? 'colorBlind' : 'plain'
  const changed = useMemo(
    () => compareTexts(current, incoming).filter((row) => row.kind !== 'same'),
    [current, incoming],
  )
  const instructionTitle = t('Instructions')

  return (
    <div className="space-y-2">
      {changed.length === 0 ? (
        <p className="text-xs text-secondary">{t('The instructions are unchanged.')}</p>
      ) : (
        <div className="rounded-md border border-line-control">
          <div className="grid grid-cols-2 bg-surface-sunken text-xs font-medium">
            <span className="px-2 py-1">{titles?.current ?? t('Your version')}</span>
            <span className="px-2 py-1">{titles?.incoming ?? t('New version')}</span>
          </div>
          <div
            role="region"
            aria-label={t('Instruction changes')}
            tabIndex={0}
            className="selectable max-h-48 overflow-auto text-xs focus-visible:outline-line-focus"
          >
            {changed.map((row, index) => (
              <div key={index} className="grid grid-cols-2">
                <div className={'px-2 py-1 ' + ('before' in row ? tones.removed[tone] : '')}>
                  {'before' in row && (
                    <div dir="auto" className="whitespace-pre-wrap break-words">
                      {row.before || ' '}
                    </div>
                  )}
                </div>
                <div className={'px-2 py-1 ' + ('after' in row ? tones.added[tone] : '')}>
                  {'after' in row && (
                    <div dir="auto" className="whitespace-pre-wrap break-words">
                      {row.after || ' '}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {original !== null && original !== current ? (
        <details className="text-xs">
          <summary className="cursor-pointer text-secondary">
            {t('Your edits since installing')}
          </summary>
          <div className="mt-2 max-h-48 space-y-2 overflow-auto">
            <VersionDiff
              before={{ title: instructionTitle, content: original }}
              after={{ title: instructionTitle, content: current }}
            />
          </div>
        </details>
      ) : null}
    </div>
  )
}

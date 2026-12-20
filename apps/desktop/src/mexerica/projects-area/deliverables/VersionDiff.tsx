import clsx from 'clsx'

import { t } from '../../../i18n'

import { lineDiff, readableLine } from './lineDiff'

const SIGNS: Record<string, string> = { '+': '+', '-': '−' }

function VersionLine({ line }: { line: string }) {
  const mark = line.slice(0, 1)
  const { plain, heading } = readableLine(line.slice(2))

  if (mark === ' ' && !plain.trim()) return <div aria-hidden className="h-2" />

  return (
    <div
      className={clsx(
        'flex gap-2 px-3 py-0.5 text-[13px] leading-6 text-main',
        mark === '+' && 'bg-success/[0.09]',
        mark === '-' && 'bg-error/[0.09]',
        heading && 'pt-2 font-semibold',
      )}
    >
      <span
        aria-hidden
        className={clsx(
          'w-3 shrink-0 select-none text-center font-semibold',
          mark === '+' ? 'text-success' : 'text-error',
        )}
      >
        {SIGNS[mark] ?? ''}
      </span>
      {mark !== ' ' && (
        <span className="sr-only">{mark === '+' ? t('Added line') : t('Removed line')}</span>
      )}
      <span className="min-w-0 whitespace-pre-wrap break-words">{plain || '\u00a0'}</span>
    </div>
  )
}

/** What changed between two versions, line by line, in the reading font: added lines in green
 *  with "+", removed in red with "−", and the title on its own when it changed. */
export function VersionDiff({
  before,
  after,
}: {
  before: { title: string; content: string }
  after: { title: string; content: string }
}) {
  return (
    <>
      {before.title !== after.title && (
        <div className="overflow-hidden rounded-lg border border-line-control/80 py-1">
          <VersionLine line={`- # ${before.title}`} />
          <VersionLine line={`+ # ${after.title}`} />
        </div>
      )}
      <div className="selectable overflow-hidden rounded-lg border border-line-control/80 py-1">
        {lineDiff(before.content, after.content).map((line, index) => (
          <VersionLine key={index} line={line} />
        ))}
      </div>
    </>
  )
}

import { AudioLines, FileText } from 'lucide-react'

import { coverageCopy } from './copy.ts'
import { formatClock } from './selection.ts'

import type { AttachmentRange, Coverage, Evidence } from './contract.ts'

function rangeText(range: AttachmentRange) {
  const copy = coverageCopy()

  return range.kind === 'pdf'
    ? copy.pdfRange(range.firstPage, range.lastPage, range.pageCount)
    : copy.audioRange(
        formatClock(range.startMs),
        formatClock(range.endMs, true),
        formatClock(range.durationMs, true),
      )
}

function where(item: Evidence) {
  return item.kind === 'pdf'
    ? coverageCopy().page(item.page)
    : `${formatClock(item.startMs)}–${formatClock(item.endMs, true)}`
}

/**
 * What a reply really received from each attachment: the part sent, whether the rest is missing
 * or unconfirmed, and the AI's own citations shown as plain, unchecked text.
 */
export function AttachmentCoverage({
  coverage,
  names,
}: {
  coverage: readonly Coverage[]
  names: Readonly<Record<string, string>>
}) {
  const copy = coverageCopy()

  if (coverage.length === 0) return null

  return (
    <section aria-label={copy.heading} className="space-y-3 text-[12px]">
      <h3 className="font-medium text-secondary">{copy.heading}</h3>
      <ul className="space-y-3">
        {coverage.map((item) => {
          const Icon = item.submitted.kind === 'pdf' ? FileText : AudioLines

          return (
            <li key={item.id} className="space-y-1">
              <div className="flex min-w-0 items-center gap-2">
                <Icon aria-hidden className="h-4 w-4 shrink-0 text-tertiary" />
                <span className="min-w-0 truncate text-[13px] text-main">
                  {names[item.id] ?? item.id}
                </span>
              </div>
              <p className="tabular-nums text-secondary">{rangeText(item.submitted)}</p>
              <p className="text-status-warning">
                {item.status === 'partial' ? copy.partial : copy.unknown}
              </p>
              {item.evidence.length === 0 ? (
                <p className="text-tertiary">{copy.noEvidence}</p>
              ) : (
                <div className="space-y-1">
                  <p className="text-tertiary">{copy.cited}</p>
                  <ul className="space-y-1">
                    {item.evidence.map((e, index) => (
                      <li key={index} className="flex gap-2">
                        <span className="shrink-0 tabular-nums text-tertiary">{where(e)}</span>
                        <q className="min-w-0 text-secondary">{e.excerpt}</q>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

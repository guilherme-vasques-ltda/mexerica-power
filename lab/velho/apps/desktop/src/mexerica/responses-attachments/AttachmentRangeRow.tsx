import { AudioLines, FileText } from 'lucide-react'
import { useState } from 'react'

import { fieldClass } from '../../components/ui/input-group'
import { locale } from '../../i18n'
import { formatSize } from '../files/contract'

import { consentCopy, rangeIssueText } from './copy.ts'
import { formatClock, parseClock, rangeIssue } from './selection.ts'

import type { AudioRange, Limits } from './contract.ts'
import type { Picked } from './selection.ts'

const INPUT = `${fieldClass} h-8 w-20 tabular-nums`

function ClockField({
  label,
  ms,
  roundUp,
  max,
  invalid,
  onChange,
}: {
  label: string
  ms: number
  roundUp?: boolean
  max: number
  invalid: boolean
  onChange: (ms: number) => void
}) {
  const [text, setText] = useState(() => formatClock(ms, roundUp))

  return (
    <input
      aria-label={label}
      aria-invalid={invalid || undefined}
      className={INPUT}
      inputMode="numeric"
      value={text}
      onChange={(e) => {
        setText(e.target.value)
        const parsed = parseClock(e.target.value)

        onChange(parsed === null ? -1 : parsed > max && parsed - max < 1000 ? max : parsed)
      }}
    />
  )
}

function TimeFields({
  range,
  limits,
  onChange,
  invalid,
}: {
  range: AudioRange
  limits: Limits
  onChange: (range: AudioRange) => void
  invalid: boolean
}) {
  const copy = consentCopy()
  const max = range.durationMs

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-secondary">
        <span>{copy.start}</span>
        <ClockField
          label={copy.start}
          ms={range.startMs}
          max={max}
          invalid={invalid}
          onChange={(startMs) => onChange({ ...range, startMs })}
        />
        <span>{copy.end}</span>
        <ClockField
          label={copy.end}
          ms={range.endMs}
          roundUp
          max={max}
          invalid={invalid}
          onChange={(endMs) => onChange({ ...range, endMs })}
        />
      </div>
      <p className="text-[12px] text-tertiary">
        {copy.length(formatClock(max, true))} · {copy.clipHint(limits.audioMs / 60_000)}
      </p>
    </div>
  )
}

export function AttachmentRangeRow({
  item,
  limits,
  onChange,
}: {
  item: Picked
  limits: Limits
  onChange: (item: Picked) => void
}) {
  const { file, range } = item

  if (range.kind === 'video') return null
  const issue = rangeIssue(range, limits)
  const Icon = range.kind === 'pdf' ? FileText : AudioLines
  const issueText = issue
    ? rangeIssueText(issue, {
        pages: range.kind === 'pdf' ? range.pageCount : undefined,
        length: range.kind === 'audio' ? formatClock(range.durationMs, true) : undefined,
        minutes: limits.audioMs / 60_000,
        maxPages: limits.pages,
      })
    : null

  return (
    <li className="space-y-2 py-3">
      <div className="flex min-w-0 items-center gap-2">
        <Icon aria-hidden className="h-4 w-4 shrink-0 text-tertiary" />
        <span className="min-w-0 truncate text-[13px] font-medium text-main">{file.name}</span>
        <span className="shrink-0 text-[12px] tabular-nums text-tertiary">
          {formatSize(file.size, locale)}
        </span>
      </div>
      {range.kind === 'pdf' ? (
        <p className="text-[12px] tabular-nums text-secondary">
          {consentCopy().wholePdf(range.pageCount)}
        </p>
      ) : (
        <TimeFields
          range={range}
          limits={limits}
          invalid={issue !== null}
          onChange={(next) => onChange({ ...item, range: next })}
        />
      )}
      {issueText && (
        <p role="alert" className="text-[12px] text-status-danger">
          {issueText}
        </p>
      )}
    </li>
  )
}

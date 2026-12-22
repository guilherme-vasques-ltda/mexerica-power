import { ShieldCheck } from 'lucide-react'
import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { protectionText, reasonText } from './texts'
import { useInstructionReview } from './useInstructionReview'

import type {
  InstructionReview as Review,
  ReviewFinding,
} from '../../../shared/mexerica/instruction-review'
import type { RefObject } from 'react'

const EXCERPT_CHARS = 160

const excerptOf = (passage: string): string =>
  passage.length > EXCERPT_CHARS ? `${passage.slice(0, EXCERPT_CHARS).trimEnd()}…` : passage

/** One passage: what it says, why it is worth a look and, when there is one, what to write. */
function Finding({
  passage,
  finding,
  current,
  onUse,
}: {
  passage: string
  finding: ReviewFinding
  /** Whether the text on screen is still the reviewed one, so its places still hold. */
  current: boolean
  onUse: (replacement: string) => void
}) {
  const id = useId()
  const { code, replacement } = finding
  // What a suggestion takes away is always in sight; a repeated line is still in the text.
  const usable = replacement === '' || passage.length <= EXCERPT_CHARS

  return (
    <li className="space-y-1">
      <p id={id} className="break-words font-mono text-[12px] text-main">
        <span dir="auto">“{excerptOf(passage)}”</span>
      </p>
      <p className="text-[12px] text-secondary">{reasonText(code)}</p>
      {replacement && (
        <p className="text-[12px] text-secondary">
          {t('Suggestion:')}{' '}
          <span dir="auto" className="text-main">
            {replacement}
          </span>
        </p>
      )}
      {replacement !== undefined && usable && (
        <Button
          type="button"
          size="xs"
          variant="secondary"
          aria-describedby={id}
          disabled={!current}
          onClick={() => onUse(replacement)}
        >
          {replacement ? t('Use suggestion') : t('Remove line')}
        </Button>
      )}
    </li>
  )
}

function statusText(state: {
  tooLong: boolean
  failed: boolean
  written: boolean
  review?: Review
}): string {
  const { review } = state

  if (state.tooLong) return t('This text is too long to review. Shorten it first.')
  if (state.failed) return t('The review did not load. You can still save.')
  if (!review) return t('Reviewing…')
  if (review.findings.length > 0)
    return t('Worth reviewing: {count}', { count: review.findings.length })
  if (state.written && review.protectionReviewed) return t('No common problems found.')

  return ''
}

/**
 * Under a Bot's instructions: the passages worth a look and what already protects every Bot.
 * It never blocks Save, and a suggestion only changes the field.
 */
export function InstructionReview({
  teamId,
  sessionId,
  text,
  onChange,
  field,
}: {
  teamId: string
  sessionId: string
  text: string
  onChange: (text: string) => void
  field: RefObject<HTMLTextAreaElement | null>
}) {
  const { offered, tooLong, failed, data } = useInstructionReview(teamId, sessionId, text)

  if (!offered || data?.review === null) return null
  const reviewed = data?.text ?? ''
  const review = data?.review
  const written = reviewed.trim() !== ''
  const status = statusText({ tooLong, failed, written, review })
  const findings = tooLong || failed ? [] : (review?.findings ?? [])

  const replace = ({ start, end }: ReviewFinding, replacement: string) => {
    onChange(text.slice(0, start) + replacement + text.slice(end))
    // The button goes away with its passage, so the field takes focus and shows what changed.
    window.requestAnimationFrame(() => {
      field.current?.focus()
      field.current?.setSelectionRange(start, start + replacement.length)
      field.current?.scrollIntoView({ block: 'nearest' })
    })
  }

  return (
    <section
      aria-label={t('Instructions review')}
      className="space-y-3 rounded-lg bg-surface-sunken p-3"
    >
      <div className="space-y-2">
        <p role="status" className="text-[12.5px] font-medium text-secondary empty:hidden">
          {status}
        </p>
        {findings.length > 0 && (
          <ul className="space-y-3">
            {findings.map((finding) => (
              <Finding
                key={`${finding.code}:${String(finding.start)}`}
                passage={reviewed.slice(finding.start, finding.end).trim()}
                finding={finding}
                current={reviewed === text}
                onUse={(replacement) => replace(finding, replacement)}
              />
            ))}
          </ul>
        )}
        {written && !tooLong && !failed && review?.protectionReviewed === false && (
          <p className="text-[12px] text-secondary">
            {t(
              'Risky phrases were not checked: that works in Portuguese, English and Spanish, and this text’s language was not recognized.',
            )}
          </p>
        )}
      </div>
      {review && review.protections.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[12.5px] font-medium text-secondary">
            {t('Already protected by Mexerica')}
          </p>
          <ul className="space-y-1">
            {review.protections.map((protection) => (
              <li key={protection} className="flex items-start gap-2 text-[12px] text-secondary">
                <ShieldCheck
                  aria-hidden
                  strokeWidth={1.75}
                  className="mt-0.5 size-3.5 shrink-0 text-tertiary"
                />
                {protectionText(protection)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-[12px] text-tertiary">
        {t(
          'This review helps find common problems. It does not guarantee that the Bot will not be fooled.',
        )}
      </p>
    </section>
  )
}

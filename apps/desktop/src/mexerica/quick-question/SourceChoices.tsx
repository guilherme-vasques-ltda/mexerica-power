import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'

import { carriedTitle } from './carry.ts'
import { privateLink } from './privateLink.ts'
import { readingLabel } from './readingLabel.ts'

import type {
  QuickQuestionContinuation,
  QuickQuestionSource,
} from '../../../shared/mexerica/quick-question.ts'

export type ContinuedRead = QuickQuestionContinuation & { lost?: boolean }

function continued(
  reads: Readonly<Record<number, ContinuedRead>>,
  id: number,
): ContinuedRead | undefined {
  return Object.hasOwn(reads, id) ? reads[id] : undefined
}

function restToken(
  source: QuickQuestionSource,
  read: ContinuedRead | undefined,
): string | undefined {
  if (read?.lost) return undefined
  if (read) return read.next

  return source.reading === 'partial' ? source.next : undefined
}

/** Cited pages, with the original numbers. A private link shows no address. */
export function SourceChoices({
  sources,
  checked,
  reads,
  readingId,
  disabled,
  onToggle,
  onRead,
  onAdd,
}: {
  sources: readonly QuickQuestionSource[]
  checked: ReadonlySet<number>
  reads: Readonly<Record<number, ContinuedRead>>
  readingId: number | undefined
  disabled: boolean
  onToggle: (id: number, on: boolean) => void
  onRead: (source: QuickQuestionSource, token: string) => void
  onAdd: (text: string) => void
}) {
  return (
    <fieldset disabled={disabled} className="flex flex-col gap-2">
      <legend className="text-xs font-medium text-secondary">{t('Cited sources')}</legend>
      {sources.map((source) => {
        const hidden = privateLink(source.url)
        const read = continued(reads, source.id)
        const token = restToken(source, read)
        const reading = read?.reading ?? source.reading
        const title = carriedTitle(source)

        return (
          <div key={source.id} className="flex min-w-0 gap-2">
            <Checkbox
              checked={checked.has(source.id)}
              aria-label={title}
              disabled={disabled}
              onCheckedChange={(on) => onToggle(source.id, on)}
            />
            <div className="min-w-0">
              <span className="text-tertiary tabular-nums">[{source.id}] </span>
              {hidden ? (
                <span dir="auto">
                  <bdi>{title}</bdi>
                </span>
              ) : (
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-link hover:underline"
                >
                  <bdi>{title}</bdi>
                </a>
              )}
              <span className="block text-xs text-tertiary">
                {hidden ? t('Private link') : source.domain} · {readingLabel(reading)}
              </span>
              {read?.text && (
                <p dir="auto" className="mt-1 whitespace-pre-wrap break-words text-main">
                  {read.text}
                </p>
              )}
              {read?.lost && (
                <p role="status" className="text-xs text-secondary">
                  {t('This part is no longer available.')}
                </p>
              )}
              <div className="mt-1 flex flex-wrap gap-2">
                {token && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={disabled || readingId !== undefined}
                    onClick={() => onRead(source, token)}
                  >
                    {readingId === source.id ? t('Reading the rest…') : t('Read the rest')}
                  </Button>
                )}
                {read?.text && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={disabled}
                    onClick={() => onAdd(read.text)}
                  >
                    {t('Add to excerpt')}
                  </Button>
                )}
              </div>
            </div>
          </div>
        )
      })}
    </fieldset>
  )
}

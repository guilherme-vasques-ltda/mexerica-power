import { locale, t } from '../../i18n'

import { sourceId } from './sourceId.ts'

import type {
  QuickQuestionAnswer,
  QuickQuestionReading,
} from '../../../shared/mexerica/quick-question.ts'

const readingLabel = (reading: QuickQuestionReading) =>
  ({
    found: t('Found in search'),
    partial: t('Partial read'),
    consulted: t('Page consulted'),
  })[reading]

function day(date: string | undefined) {
  const at = date ? Date.parse(date) : NaN

  if (Number.isNaN(at)) return undefined

  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(at)
}

export function SourceList({ answer, listId }: { answer: QuickQuestionAnswer; listId: string }) {
  if (answer.sources.length === 0) return null

  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-xs font-medium text-secondary">
        {answer.service
          ? t('Sources from {service}', { service: answer.service })
          : t('Cited sources')}
      </h3>
      <ol className="flex flex-col gap-1.5">
        {answer.sources.map((source) => (
          <li key={source.id} id={sourceId(listId, source.id)} className="flex gap-2">
            <span aria-hidden className="shrink-0 tabular-nums text-tertiary">
              [{source.id}]
            </span>
            <span className="min-w-0">
              <a
                href={source.url}
                target="_blank"
                rel="noopener noreferrer"
                dir="auto"
                className="block text-link outline-none hover:underline focus-visible:ring-1 focus-visible:ring-line-focus"
              >
                {source.title}
              </a>
              <span className="block text-xs text-tertiary">
                {[source.domain, day(source.date), readingLabel(source.reading)]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

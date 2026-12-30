import { ChevronRight, Globe } from 'lucide-react'

import { INLINE_LINK } from '../../components/ui/inline-link'
import { locale, t } from '../../i18n'
import { useNow } from '../bot-bridge/stateText'
import { sourceOutdated } from './sources'

import type { ResearchReading, ResearchSources } from './sources'

function labelOf(reading: ResearchReading) {
  switch (reading) {
    case 'found':
      return t('Found in search')
    case 'partial':
      return t('Partial read')
    case 'consulted':
      return t('Page consulted')
  }
}

const day = (date: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  )

/** The sources returned by research, in one line that opens to the links. */
export function ResearchSourcesCard({
  found,
  now: asOf,
}: {
  found: ResearchSources
  now?: number
}) {
  const clock = useNow()
  const now = asOf ?? clock
  const stale = found.sources.some((source) => sourceOutdated(source, now))

  return (
    <details className="group text-[12.5px] text-secondary">
      <summary className="-mx-1.5 flex w-fit max-w-full cursor-pointer list-none items-center gap-1.5 rounded-md px-1.5 py-0.5 outline-none hover:text-main focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus">
        <Globe aria-hidden className="h-3.5 w-3.5 flex-shrink-0 text-tertiary" strokeWidth={2} />
        <span className="min-w-0 truncate">
          {t('Sources from {service}: {count}', {
            service: found.service,
            count: found.sources.length,
          })}
        </span>
        {stale && <span className="text-status-warning">{t('Source may be outdated')}</span>}
        <ChevronRight
          aria-hidden
          className="h-3.5 w-3.5 flex-shrink-0 opacity-60 transition-transform group-open:rotate-90 motion-reduce:transition-none"
          strokeWidth={1.8}
        />
      </summary>
      <ol className="mt-1.5 space-y-1 ps-5">
        {found.sources.map((source, index) => (
          <li key={`${index}:${source.url}`} className="min-w-0">
            <a
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              title={source.url}
              className={`${INLINE_LINK} rounded [overflow-wrap:anywhere] outline-none focus-visible:ring-1 focus-visible:ring-line-focus`}
            >
              {source.title}
            </a>
            <span className="text-tertiary">
              {' '}
              · {source.domain}
              {source.date && <> · {day(source.date)}</>}
              {source.reading && <> · {labelOf(source.reading)}</>}
            </span>
            {found.service === 'Mexerica' && (
              <span className="block text-tertiary">
                {t('Last read: {date}', {
                  date: source.readAt
                    ? new Date(source.readAt).toLocaleString(locale)
                    : t('Unknown'),
                })}
                {sourceOutdated(source, now) && <> · {t('Source may be outdated')}</>}
              </span>
            )}
          </li>
        ))}
      </ol>
    </details>
  )
}

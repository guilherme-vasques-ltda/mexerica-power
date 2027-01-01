import { ExternalLink } from 'lucide-react'

import { t } from '../../i18n'

/** A picture from another site, which opens there. Neither this page nor its address goes along. */
export function OutsideImageLink({ href, host }: { href: string; host: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      referrerPolicy="no-referrer"
      onClick={(event) => event.stopPropagation()}
      className="my-1 inline-flex max-w-full items-center gap-2 rounded-lg border border-line-control px-4 py-6 text-sm text-secondary no-underline hover:text-main"
    >
      <ExternalLink aria-hidden className="size-4 shrink-0" strokeWidth={2} />
      <span className="min-w-0 break-words">
        {t('This image is on {domain}. Open it in another tab', { domain: host })}
      </span>
    </a>
  )
}

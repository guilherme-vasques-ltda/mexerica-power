import { isSafeUrl } from '@mexerica/chat-ui'
import { ExternalLink } from 'lucide-react'

import { Callout } from './Callout'

import type { CalloutBlock as CatalogCalloutBlock } from '@mexerica/chat-ui'
import type { ComponentType } from 'react'

/** Renders a catalog `callout@1` block by reusing the Phase 0 `Callout` visual and chat Markdown. */
export function CalloutBlock({
  block,
  Markdown,
}: {
  block: CatalogCalloutBlock
  Markdown: ComponentType<{ children: string }>
}) {
  const { tone, title, body, link } = block.props
  const safeLink = link && isSafeUrl(link.url) ? link : null

  return (
    <Callout type={tone} title={title}>
      <Markdown>{body}</Markdown>
      {safeLink && (
        <div className="mt-2">
          <a
            href={safeLink.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[12.5px] font-medium text-action-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            <span>{safeLink.label}</span>
            <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={2} />
          </a>
        </div>
      )}
    </Callout>
  )
}

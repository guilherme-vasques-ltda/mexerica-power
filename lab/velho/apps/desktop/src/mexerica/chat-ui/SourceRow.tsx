import clsx from 'clsx'
import { ExternalLink, FileText, Globe, Link2, PanelRight } from 'lucide-react'
import { useContext, useState } from 'react'

import { ChatLinkMenuContext, isChatMenuLink } from '../../components/agent/chatLinkMenuContext'
import { ContextMenu } from '../../components/ContextMenu'
import { t } from '../../i18n'
import { linkClickMode } from '../../lib/linkClickMode'
import { isMac } from '../../lib/platform'

import { domainInitial, resolveSourceDomain, safeSourceUrl } from './sourcesHelpers'

import type { ContextMenuItem } from '../../components/ContextMenu'
import type { SourceItem } from '@mexerica/chat-ui'
import type { MouseEvent, ReactNode } from 'react'

function SourceBadge({ item, domain }: { item: SourceItem; domain: string | null }) {
  if (!item.url && item.fileRef) {
    return (
      <span
        aria-hidden="true"
        className="flex size-5 shrink-0 items-center justify-center rounded bg-surface-sunken text-secondary"
      >
        <FileText className="size-3.5" strokeWidth={2} />
      </span>
    )
  }
  const initial = domainInitial(domain)

  return (
    <span
      aria-hidden="true"
      className="flex size-5 shrink-0 items-center justify-center rounded bg-surface-sunken text-[11px] font-semibold text-secondary"
    >
      {initial ?? <Globe className="size-3.5" strokeWidth={2} />}
    </span>
  )
}

function SourceEntryLink({
  href,
  title,
  children,
}: {
  href: string
  title?: string
  children: ReactNode
}) {
  const menuActions = useContext(ChatLinkMenuContext)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!menuActions?.open) return
    const mode = linkClickMode(event, isMac)

    if (!mode) return
    if (menuActions.open(href, mode === 'beside')) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  const handleContextMenu = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!menuActions || !isChatMenuLink(href)) return
    event.preventDefault()
    event.stopPropagation()
    setMenu({ x: event.clientX, y: event.clientY })
  }

  const items: ContextMenuItem[] = menuActions
    ? [
        {
          key: 'open-in-app',
          label: t('Open in Nuphos'),
          icon: PanelRight,
          onSelect: () => menuActions.openInApp(href),
        },
        {
          key: 'open-external',
          label: t('Open in external browser'),
          icon: ExternalLink,
          onSelect: () => menuActions.openExternal(href),
        },
        { key: 'sep', separator: true },
        {
          key: 'copy-link',
          label: t('Copy link'),
          icon: Link2,
          onSelect: () => menuActions.copyLink(href),
        },
      ]
    : []

  return (
    <>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        title={title}
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        className="group flex min-w-0 flex-1 items-start gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        {children}
      </a>
      {menu && items.length > 0 && (
        <ContextMenu x={menu.x} y={menu.y} items={items} onClose={() => setMenu(null)} />
      )}
    </>
  )
}

function sourceMeta(item: SourceItem, domain: string | null): string | null {
  if (!item.fileRef) return domain
  if (item.fileRef.page) {
    return `${item.fileRef.name} · ${t('p. {page}', { page: item.fileRef.page })}`
  }

  return item.fileRef.name
}

export function SourceRow({
  item,
  highlighted,
  registerRef,
}: {
  item: SourceItem
  highlighted: boolean
  registerRef: (id: number, el: HTMLLIElement | null) => void
}) {
  const domain = resolveSourceDomain(item)
  const href = safeSourceUrl(item)
  const tooltip = item.snippet ? `${item.title} — ${item.snippet}` : item.title
  const meta = sourceMeta(item, domain)

  const content = (
    <>
      <span className="mt-0.5 inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded bg-surface-muted px-1 text-[11px] font-medium tabular-nums text-secondary">
        {item.id}
      </span>
      <SourceBadge item={item} domain={domain} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 text-[13px] font-medium leading-snug text-main group-hover:text-action-primary">
          <span className="truncate">{item.title}</span>
          {href && (
            <ExternalLink
              aria-hidden="true"
              className="size-3 shrink-0 text-tertiary group-hover:text-action-primary"
              strokeWidth={2}
            />
          )}
        </div>
        {meta && <div className="truncate text-[11.5px] text-tertiary">{meta}</div>}
        {item.snippet && (
          <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-secondary">
            {item.snippet}
          </p>
        )}
      </div>
    </>
  )

  return (
    <li
      ref={(el) => registerRef(item.id, el)}
      data-source-item-id={item.id}
      data-source-tooltip={tooltip}
      className={clsx(
        'flex items-start gap-2 rounded-md border px-2.5 py-2 transition-colors',
        highlighted
          ? 'border-action-primary bg-action-primary/10 ring-1 ring-action-primary'
          : 'border-line-control/60 bg-surface hover:bg-surface-hover/50',
      )}
    >
      {href ? (
        <SourceEntryLink href={href} title={tooltip}>
          {content}
        </SourceEntryLink>
      ) : (
        <div title={tooltip} className="flex min-w-0 flex-1 items-start gap-2">
          {content}
        </div>
      )}
    </li>
  )
}

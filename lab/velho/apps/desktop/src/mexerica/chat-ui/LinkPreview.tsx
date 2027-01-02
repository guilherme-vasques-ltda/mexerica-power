import { useQuery } from '@tanstack/react-query'
import { Link2 } from 'lucide-react'
import { useContext } from 'react'

import { ChatLinkMenuContext } from '../../components/agent/chatLinkMenuContext'
import { queryClient } from '../../lib/query/client'
import { PrivateMedia } from '../broadcast-mode/PrivateMedia'

import { ChatUiTeamContext } from './chatUiTeam'

import type { FetchedLinkPreview, LinkPreviewAnswer } from '../../../shared/mexerica/chat-previews'
import type { LinkPreviewBlock } from '@mexerica/chat-ui'
import type { MouseEvent } from 'react'

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** Asks this app's server, never the site; an old server or a failure leaves the Bot's text. */
function useFetchedPreview(url: string) {
  const teamId = useContext(ChatUiTeamContext)

  return useQuery(
    {
      queryKey: ['team', teamId ?? '', 'mexerica-link-preview', url] as const,
      queryFn: () => window.api.mexericaChatLinkPreview(teamId!, url),
      enabled: Boolean(teamId),
      staleTime: 30 * 60 * 1000,
      retry: false,
    },
    queryClient,
  ).data
}

/**
 * link-preview@1 (MEP-1100): a cited page as a card with its title, description and image, all
 * fetched by the server. A team with previews off sees only the link. Opens like any chat link.
 */
export function LinkPreview({ block }: { block: LinkPreviewBlock }) {
  return <LinkPreviewCard block={block} answer={useFetchedPreview(block.props.url)} />
}

/** The card for what the server answered; undefined or null while it has not, or cannot. */
export function LinkPreviewCard({
  block,
  answer,
}: {
  block: LinkPreviewBlock
  answer: LinkPreviewAnswer | null | undefined
}) {
  const { url } = block.props
  const menu = useContext(ChatLinkMenuContext)
  const fetched: FetchedLinkPreview | null = answer?.enabled ? answer.preview : null
  const host = hostOf(url)
  const title = fetched?.title ?? block.props.title ?? host

  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || !menu) return
    if (menu.open(url, event.metaKey || event.ctrlKey)) event.preventDefault()
  }

  if (answer?.enabled === false) {
    return (
      <a href={url} target="_blank" rel="noreferrer" onClick={open} className="text-link underline">
        {title}
      </a>
    )
  }
  const description = fetched?.description ?? block.props.description

  const card = (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      onClick={open}
      title={url}
      className="my-2 flex max-w-[520px] overflow-hidden rounded-xl border border-line-control bg-surface-muted no-underline transition-colors hover:bg-surface-hover"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-3">
        <span className="flex items-center gap-1.5 text-[12px] text-tertiary">
          <Link2 aria-hidden className="size-3.5 shrink-0" strokeWidth={2} />
          <span className="truncate">{fetched?.siteName ?? host}</span>
        </span>
        <span className="line-clamp-2 text-[14px] font-medium text-main">{title}</span>
        {description && (
          <span className="line-clamp-2 text-[12.5px] text-secondary">{description}</span>
        )}
      </div>
      {fetched?.image && (
        <img
          src={fetched.image}
          alt=""
          className="w-28 shrink-0 self-stretch object-cover"
          draggable={false}
        />
      )}
    </a>
  )

  return (
    <PrivateMedia
      kind="preview"
      itemKey={fetched?.image ?? url}
      className="flex max-w-[520px]"
      toggle={Boolean(fetched?.image)}
      inert={false}
      coverClassName="bottom-2 start-auto top-2 h-auto w-28"
    >
      {card}
    </PrivateMedia>
  )
}

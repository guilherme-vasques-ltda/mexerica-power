import { fitMapView, openStreetMapUrl } from '@mexerica/chat-ui'
import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ExternalLink } from 'lucide-react'
import { useContext } from 'react'

import { ChatLinkMenuContext } from '../../components/agent/chatLinkMenuContext'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { useBroadcastModeEnabled } from '../broadcast-mode/broadcastStore'
import { PrivateMedia } from '../broadcast-mode/PrivateMedia'

import { ChatUiTeamContext } from './chatUiTeam'

import type { StaticMapAnswer } from '../../../shared/mexerica/chat-previews'
import type { MapBlock as MapBlockData } from '@mexerica/chat-ui'
import type { MouseEvent } from 'react'

/** Asks this app's server, never the map's; an old server or a failure leaves the list alone. */
function useStaticMap(block: MapBlockData) {
  const teamId = useContext(ChatUiTeamContext)
  const { pins, zoom } = block.props

  return useQuery(
    {
      queryKey: [
        'team',
        teamId ?? '',
        'mexerica-chat-map',
        zoom ?? null,
        pins.map((pin) => [pin.lat, pin.lng]),
      ] as const,
      queryFn: () => window.api.mexericaChatMap(teamId!, pins, zoom),
      enabled: Boolean(teamId),
      staleTime: 60 * 60 * 1000,
      retry: false,
    },
    queryClient,
  ).data
}

const coordinate = (value: number) => String(Number(value.toFixed(5)))

/**
 * map@1 (MEP-1101): places on a static map the server drew, with their list. The device opens
 * OpenStreetMap only on a click ("Open in map"); a team with maps off sees only the list.
 */
export function MapBlock({ block }: { block: MapBlockData }) {
  return <MapBlockCard block={block} answer={useStaticMap(block)} />
}

/** The card for what the server answered; undefined while it has not, null when it cannot. */
export function MapBlockCard({
  block,
  answer,
}: {
  block: MapBlockData
  answer: StaticMapAnswer | null | undefined
}) {
  const { pins, title, zoom } = block.props
  const menu = useContext(ChatLinkMenuContext)
  const map = answer?.enabled ? answer.map : null
  const covering = useBroadcastModeEnabled()
  const loading = answer === undefined
  const href = openStreetMapUrl(fitMapView(pins, map?.zoom ?? zoom), pins.length === 1)

  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || !menu) return
    if (menu.open(href, event.metaKey || event.ctrlKey)) event.preventDefault()
  }

  return (
    <figure className="my-2 max-w-[640px] overflow-hidden rounded-xl border border-line-control bg-surface-muted">
      {title && (
        <figcaption className="px-3 pt-3 text-[14px] font-medium text-main">{title}</figcaption>
      )}
      {loading && (
        <div
          aria-hidden
          className="mt-3 aspect-[2/1] w-full animate-pulse bg-surface-hover"
          data-testid="map-loading"
        />
      )}
      {map && (
        <PrivateMedia itemKey={map.image} className="mt-3 block">
          <img
            src={map.image}
            width={map.width}
            height={map.height}
            alt={title ?? t('Map of the places listed below')}
            className={clsx('block aspect-[2/1] h-auto w-full', !covering && 'mt-3')}
            draggable={false}
          />
        </PrivateMedia>
      )}
      <ol className="max-h-60 overflow-y-auto px-3 py-2">
        {pins.map((pin, i) => (
          <li
            key={`${i}-${pin.lat}-${pin.lng}`}
            className="flex items-baseline gap-2 py-1 text-[13px]"
          >
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-line-control bg-surface-hover text-[11px] font-semibold text-main tabular-nums">
              {i + 1}
            </span>
            <span className="min-w-0 flex-1 truncate text-main">{pin.label}</span>
            <span className="shrink-0 text-[12px] text-tertiary tabular-nums">
              {coordinate(pin.lat)}, {coordinate(pin.lng)}
            </span>
          </li>
        ))}
      </ol>
      <div className="flex items-center justify-end gap-3 border-t border-line-control px-3 py-2">
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          onClick={open}
          className="flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-link"
        >
          {t('Open in map')}
          <ExternalLink aria-hidden className="size-3.5" strokeWidth={2} />
        </a>
      </div>
    </figure>
  )
}

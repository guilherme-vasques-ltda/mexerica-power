import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { ArtifactThumbnail } from '../../components/agent/artifacts/ArtifactFrame'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { PrivateMedia } from '../broadcast-mode/PrivateMedia'

import type { ListedPage } from '../../../shared/mexerica/pages'

/** The first screen of a page, from its file in the Bot's Drive, read when it comes into view. */
export function PageThumbnail({ page }: { page: ListedPage }) {
  const box = useRef<HTMLSpanElement>(null)
  const [seen, setSeen] = useState(false)
  const { origin } = page

  useEffect(() => {
    if (!box.current) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setSeen(true)
    })

    observer.observe(box.current)

    return () => observer.disconnect()
  }, [])
  const html = useQuery(
    {
      queryKey: [
        ...queryKeys.team(origin?.teamId ?? ''),
        'mexerica-page-file',
        origin?.botId,
        origin?.fileId,
      ],
      queryFn: async () => {
        const { teamId, botId, fileId } = origin!
        const bytes = await window.api.mexericaBotStorageBytes(teamId, botId, fileId)

        return bytes && new TextDecoder().decode(bytes)
      },
      enabled: seen && origin !== null,
      staleTime: Infinity,
      retry: false,
    },
    queryClient,
  ).data

  return (
    <PrivateMedia
      kind="preview"
      itemKey={html ?? page.id}
      className="block shrink-0"
      toggle={Boolean(html)}
      compact
    >
      <span
        ref={box}
        aria-hidden
        className="relative block h-16 w-[104px] shrink-0 overflow-hidden rounded-lg border border-line-control bg-surface-sunken"
      >
        {html && <ArtifactThumbnail html={html} title={page.title} />}
      </span>
    </PrivateMedia>
  )
}

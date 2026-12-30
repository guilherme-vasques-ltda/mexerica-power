import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { ArtifactThumbnail } from '../../components/agent/artifacts/ArtifactFrame'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import type { PageOrigin } from '../../../shared/mexerica/pages'
import type { ReactNode } from 'react'

/** The first screen of a page, from its file in the Bot's Drive, read when it comes into view. */
export function PageThumbnail({
  origin,
  title,
  className,
  fallback,
}: {
  origin: (Pick<PageOrigin, 'teamId' | 'botId'> & { fileId: string }) | null
  title: string
  className: string
  fallback?: ReactNode
}) {
  const box = useRef<HTMLSpanElement>(null)
  const [seen, setSeen] = useState(false)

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
      queryKey: queryKeys.pageThumbnail(origin?.teamId ?? '', origin?.botId, origin?.fileId),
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
    <span ref={box} aria-hidden className={className}>
      {html ? <ArtifactThumbnail html={html} title={title} /> : fallback}
    </span>
  )
}

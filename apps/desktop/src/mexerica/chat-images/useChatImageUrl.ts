import { useEffect, useState } from 'react'

import type { ChatImageScope } from '../../../shared/mexerica/chat-images'

function imageType(bytes: Uint8Array): string {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg'
  if (String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP') return 'image/webp'

  return ''
}

type Shown = { key: string; url?: string; missing?: true }

/** Reads one saved image only while it is on screen; the Blob URL is revoked when it leaves. */
export function useChatImageUrl({ teamId, sessionId }: ChatImageScope, id: string | undefined) {
  const key = JSON.stringify([teamId, sessionId, id])
  const [shown, show] = useState<Shown>()

  useEffect(() => {
    if (!id) return
    let live = true
    let url: string | undefined

    window.api.imageStudioRead({ teamId, sessionId }, id).then(
      (bytes) => {
        if (!live) return
        if (!bytes?.length) return show({ key, missing: true })
        url = URL.createObjectURL(new Blob([bytes], { type: imageType(bytes) }))
        show({ key, url })
      },
      () => {
        if (live) show({ key, missing: true })
      },
    )

    return () => {
      live = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [id, key, sessionId, teamId])

  const current = id && shown?.key === key ? shown : undefined

  return { url: current?.url, missing: Boolean(current?.missing), loading: Boolean(id) && !current }
}

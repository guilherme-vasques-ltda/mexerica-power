import { useQuery } from '@tanstack/react-query'
import { Image as ImageIcon } from 'lucide-react'
import { useMemo, useState } from 'react'

import { api } from '../../api'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { isHeavyDrawing } from './heavyDrawing'
import { SvgFrame } from './SvgFrame'

/** Where an SVG file is read from: its record, not its link. */
export type SvgSource = {
  teamId: string
  groupId: string
  fileId: string
  channelId?: string
  sessionId?: string
}

const MAX_BYTES = 2 * 1024 * 1024

/** An SVG someone sent, drawn in the isolated frame. It takes no click: what holds it does. */
export function SvgFile({
  source,
  name,
  className,
}: {
  source: SvgSource
  name: string
  className?: string
}) {
  const [stuck, setStuck] = useState(false)
  const { data, isPending } = useQuery(
    {
      queryKey: queryKeys.svgFile(source.teamId, source.groupId, source.fileId),
      staleTime: Infinity,
      queryFn: async () => {
        const bytes = await api.fileTransferReadOne({ ...source, maxBytes: MAX_BYTES })

        return bytes ? new TextDecoder().decode(bytes) : null
      },
    },
    queryClient,
  )
  const drawable = useMemo(() => Boolean(data) && !isHeavyDrawing(data ?? ''), [data])

  if (!data || !drawable || stuck)
    return (
      <span
        role={isPending ? 'status' : 'img'}
        aria-label={isPending ? t('Loading {name}', { name }) : t('Preview unavailable')}
        title={isPending ? undefined : t('Preview unavailable')}
        className="flex h-full w-full items-center justify-center text-tertiary"
      >
        <ImageIcon className="h-5 w-5" />
      </span>
    )

  return (
    <span aria-hidden inert className="pointer-events-none block h-full w-full">
      <SvgFrame svg={data} title={name} className={className} onStuck={() => setStuck(true)} />
    </span>
  )
}

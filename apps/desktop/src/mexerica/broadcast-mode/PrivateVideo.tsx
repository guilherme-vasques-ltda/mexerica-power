import { useLayoutEffect, useRef, useState } from 'react'

import { usePrivateMediaCovered } from './usePrivateMediaCovered'

import type { ComponentProps, RefObject } from 'react'

/** A video that neither loads nor plays until its item is shown, and pauses when covered again. */
export function PrivateVideo({
  itemKey,
  src,
  autoPlay,
  onPlay,
  ref,
  ...props
}: Omit<ComponentProps<'video'>, 'ref'> & {
  itemKey: string
  ref?: RefObject<HTMLVideoElement | null>
}) {
  const covered = usePrivateMediaCovered(itemKey)
  const own = useRef<HTMLVideoElement>(null)
  const video = ref ?? own
  const [loaded, setLoaded] = useState(covered ? undefined : src)

  if (!covered && loaded !== src) setLoaded(src)

  useLayoutEffect(() => {
    if (covered) video.current?.pause()
  }, [covered, video])

  return (
    <video
      {...props}
      ref={video}
      // A file already shown stays loaded, so covering it keeps the place where it stopped.
      src={loaded === src ? src : undefined}
      autoPlay={autoPlay && !covered}
      onPlay={(event) => {
        if (covered) event.currentTarget.pause()
        else onPlay?.(event)
      }}
    />
  )
}

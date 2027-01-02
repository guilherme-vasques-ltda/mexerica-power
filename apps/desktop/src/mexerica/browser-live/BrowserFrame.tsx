import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { PrivateMedia } from '../broadcast-mode/PrivateMedia'

import type { BrowserLiveTab as LiveTab } from '../../../shared/mexerica/browser-profiles'
import type { BrowserScope } from './useBrowserLive'

type FrameProps = BrowserScope & {
  tab: LiveTab
  reply?: boolean
  enlarged?: boolean
  legacyOnly?: true
}

/** Unmount the image and discard late replies on pause, tab change or lost visibility. */
export function BrowserFrame(props: FrameProps) {
  const box = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!box.current || typeof window.IntersectionObserver === 'undefined') return
    let inView = false
    const update = () => setVisible(inView && !document.hidden)
    const observer = new window.IntersectionObserver((entries) => {
      inView = entries.at(-1)?.isIntersecting === true
      update()
    })

    observer.observe(box.current)
    document.addEventListener('visibilitychange', update)

    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', update)
    }
  }, [])

  return (
    <div
      ref={box}
      className={`flex aspect-[8/5] w-full items-center justify-center overflow-hidden rounded-lg bg-surface-sunken text-xs text-tertiary ${props.enlarged ? 'max-h-[60vh] min-[760px]:max-h-[35vh]' : 'max-h-[35vh]'}`}
    >
      {visible && <Picture {...props} />}
    </div>
  )
}

function Picture({ session, team, tab, reply, legacyOnly }: FrameProps) {
  const { id, origin, captureRevision } = tab
  const operation = reply ? tab.execution?.operation : undefined
  const turn = reply ? tab.execution?.turn : undefined
  const [image, setImage] = useState<string | null>()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (failed) return
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let misses = 0
    let revision = 0
    const unsubscribe = window.api.onBrowserLiveChanged?.(() => {
      revision++
      setImage(undefined)
    })
    const next = async () => {
      if (!active || document.hidden) return
      const requested = revision

      try {
        const { tabs, frame } = await window.api.browserLive({
          session,
          team,
          action: 'frame',
          id,
          ...(operation && turn ? { operation, turn } : {}),
          ...(legacyOnly ? { legacyOnly } : {}),
        })

        if (!active || document.hidden) return
        if (requested === revision) {
          const current = tabs.find((item) => item.id === id)

          if (
            !current ||
            current.paused ||
            current.previewAllowed === false ||
            current.captureRevision !== captureRevision ||
            current.origin !== origin ||
            (reply &&
              (current.execution?.operation !== operation || current.execution?.turn !== turn))
          ) {
            setImage(null)
          } else {
            if (frame && !/^data:image\/(?:jpeg|png|webp);base64,/.test(frame))
              throw new Error('No browser frame')
            misses = 0
            setImage(frame || null)
          }
        }
      } catch (err) {
        if (!active) return
        setImage(undefined)
        if (++misses >= 3) {
          setFailed(true)
          toast.apiError(t('Could not load the browser preview'), err, {
            fallback: t('Try again.'),
          })

          return
        }
      }
      timer = setTimeout(() => void next(), 500)
    }

    void next()

    return () => {
      active = false
      clearTimeout(timer)
      unsubscribe?.()
    }
  }, [id, session, team, origin, captureRevision, reply, operation, turn, failed, legacyOnly])

  if (failed)
    return (
      <Button variant="secondary" size="sm" onClick={() => setFailed(false)}>
        {t('Reload preview')}
      </Button>
    )

  return image ? (
    <PrivateMedia
      kind="preview"
      itemKey={`browser:${team}:${session}:${id}`}
      className="block size-full"
    >
      <img
        className="size-full object-contain"
        src={image}
        draggable={false}
        alt={t('Page preview: {title}', { title: URL.parse(origin)?.hostname ?? '' })}
      />
    </PrivateMedia>
  ) : (
    <span role="status">
      {image === null ? t('Image preview unavailable') : t('Loading preview…')}
    </span>
  )
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { clsx } from 'clsx'
import { useEffect, useMemo, useRef, useState } from 'react'

import { useStableCallback } from '../../../hooks/useStableCallback'
import { t } from '../../../i18n'
import { PrivateMedia } from '../../../mexerica/broadcast-mode/PrivateMedia'
import { useFrameRestarts } from '../../../mexerica/svg-frame/frameRestarts'
import { userIsActingOn } from '../visualize/userIsActingOn'

import { ARTIFACT_FRAME_NAME } from './artifactFrameName'
import {
  ARTIFACT_FRAME_SANDBOX,
  ARTIFACT_THUMBNAIL_SANDBOX,
  artifactSrcDoc,
  parseArtifactClick,
  readArtifactFrameMessage,
  readArtifactLink,
  simulationHtml,
} from './artifactSandbox'

import type { ArtifactClick, ArtifactFrameMessage } from './artifactSandbox'

/** One link per click at most: a page cannot open a burst of tabs behind one activation. */
const OPEN_GAP_MS = 800

/** An HTML artifact, live, in its sandbox. Pages are drawn on white unless they paint their own ground. */
export function ArtifactFrame({
  html,
  title,
  onReady,
  onError,
  onEscape,
  onArrow,
  onClickTarget,
  onBlocked,
  className,
  simulation = false,
  sandbox = ARTIFACT_FRAME_SANDBOX,
}: {
  html: string
  title: string
  onReady?: (frame: HTMLIFrameElement) => void
  onError?: (message: string) => void
  /** Escape pressed while the page had the keyboard; the frame around it may want to step back. */
  onEscape?: () => void
  /** Left or right pressed in the page outside a field, and the page left it alone. */
  onArrow?: (direction: 'left' | 'right') => void
  /** Every click inside the page: what was clicked, so a prototype can follow it. */
  onClickTarget?: (click: ArtifactClick) => void
  /** The policy kept the page from loading `url` from the web. */
  onBlocked?: (url: string) => void
  className?: string
  simulation?: boolean
  sandbox?: string
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const channel = useMemo(() => crypto.randomUUID(), [])
  const printable = Boolean(onReady)
  const srcDoc = useMemo(
    () =>
      artifactSrcDoc(
        simulation ? simulationHtml(html, document) : html,
        channel,
        simulation,
        printable,
      ),
    [html, channel, simulation, printable],
  )
  const report = useStableCallback((message: string) => onError?.(message))
  const escape = useStableCallback(() => onEscape?.())
  const arrow = useStableCallback((message: string) => {
    if (message === 'left' || message === 'right') onArrow?.(message)
  })
  const clicked = useStableCallback((message: string) => {
    const click = parseArtifactClick(message)

    if (click) onClickTarget?.(click)
  })

  const lastOpen = useRef(0)
  const open = useStableCallback((message: string) => {
    if (simulation) return
    const url = readArtifactLink(message)
    const now = Date.now()

    if (!url || !userIsActingOn(frame.current) || now - lastOpen.current < OPEN_GAP_MS) return
    lastOpen.current = now
    // The app opens it, so it goes to the browser like any other link in a reply.
    window.open(url, '_blank', 'noopener')
  })

  const blocked = useStableCallback((url: string) => {
    onBlocked?.(url)
    report(t('{url} was not loaded: the preview does not load anything from the web.', { url }))
  })

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      const own: MessageEventSource | null = frame.current?.contentWindow ?? null

      if (!own || event.source !== own || event.origin !== 'null') return
      const message = readArtifactFrameMessage(event.data, channel)

      if (message) handlers[message.type](message.message)
    }
    const handlers: Record<ArtifactFrameMessage['type'], (message: string) => void> = {
      error: report,
      escape: () => escape(),
      arrow,
      click: clicked,
      blocked,
      open,
    }

    window.addEventListener('message', receive)

    return () => window.removeEventListener('message', receive)
  }, [channel, report, escape, arrow, clicked, blocked, open])

  const restarts = useFrameRestarts()

  return (
    <PrivateMedia kind="preview" itemKey={html} className={clsx('block', className)}>
      <iframe
        key={restarts}
        ref={frame}
        onLoad={(event) => onReady?.(event.currentTarget)}
        name={ARTIFACT_FRAME_NAME}
        title={title}
        srcDoc={srcDoc}
        sandbox={simulation ? ARTIFACT_THUMBNAIL_SANDBOX : sandbox}
        referrerPolicy="no-referrer"
        className={clsx('block border-0 bg-white [color-scheme:light]', className)}
      />
    </PrivateMedia>
  )
}

const THUMB_WIDTH = 1280

/**
 * The top of a page at desktop width, scaled into the card. It only loads once
 * the card scrolls into view, and never takes focus or clicks.
 */
export function ArtifactThumbnail({ html, title }: { html: string; title: string }) {
  const box = useRef<HTMLSpanElement>(null)
  const [width, setWidth] = useState(0)
  const [seen, setSeen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    const node = box.current

    if (!node) return
    const resize = new ResizeObserver((entries) => {
      for (const entry of entries) setWidth(entry.contentRect.width)
    })
    const reveal = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setSeen(true)
      },
      { rootMargin: '200px' },
    )

    resize.observe(node)
    reveal.observe(node)

    return () => {
      resize.disconnect()
      reveal.disconnect()
    }
  }, [])

  const scale = width / THUMB_WIDTH

  return (
    <span ref={box} aria-hidden inert className="pointer-events-none absolute inset-0 bg-white">
      {seen && width > 0 && (
        <span
          className="absolute left-0 top-0 block origin-top-left"
          style={{
            width: THUMB_WIDTH,
            height: `${String(100 / scale)}%`,
            transform: `scale(${String(scale)})`,
          }}
        >
          <ArtifactFrame
            html={html}
            title={title}
            className="h-full w-full"
            sandbox={ARTIFACT_THUMBNAIL_SANDBOX}
            onBlocked={() =>
              setNotice(
                (before) => before ?? t('Parts of this page load from the web and are not shown.'),
              )
            }
          />
        </span>
      )}
      {notice && (
        <span className="absolute inset-x-0 bottom-0 block bg-main px-2 py-1 text-[11px] text-secondary">
          {notice}
        </span>
      )}
    </span>
  )
}

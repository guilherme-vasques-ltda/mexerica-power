// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useMemo, useRef, useState } from 'react'

import { useStableCallback } from '../../../hooks/useStableCallback'
import { useTheme } from '../../../hooks/useTheme'
import { t } from '../../../i18n'
import { PrivateMedia } from '../../../mexerica/broadcast-mode/PrivateMedia'
import { useFrameRestarts } from '../../../mexerica/svg-frame/frameRestarts'
import { readArtifactFrameMessage } from '../artifacts/artifactSandbox'

import { userIsActingOn } from './userIsActingOn'
import {
  VISUALIZE_FRAME_SANDBOX,
  clampVisualizeHeight,
  readVisualizeMessage,
  visualizeSrcDoc,
} from './visualizeSandbox'
import { VISUALIZE_FRAME_NAME } from './visualizeFrameName'
import { readVisualizeTheme } from './visualizeTheme'

/** One prompt per click at most: a page cannot queue a burst behind one activation. */
const PROMPT_GAP_MS = 800

export function VisualizeFrame({
  html,
  title,
  onSend,
  onInsert,
  onError,
}: {
  html: string
  title: string
  onSend?: (text: string) => void
  onInsert?: (text: string) => void
  onError?: (message: string) => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const { resolved } = useTheme()
  const channel = useMemo(() => crypto.randomUUID(), [])
  // The first theme is baked in so the page never flashes; later ones are posted in.
  const [initialTheme] = useState(resolved)
  const srcDoc = useMemo(
    () => visualizeSrcDoc(html, channel, readVisualizeTheme(initialTheme)),
    [html, channel, initialTheme],
  )
  const [height, setHeight] = useState(160)
  // The document that navigated itself away, so a new one starts clean.
  const [stopped, setStopped] = useState<string | null>(null)
  const loaded = useRef<string | null>(null)
  const restarts = useFrameRestarts()
  const drawing = `${String(restarts)}${srcDoc}`
  const lastPrompt = useRef(0)
  const send = useStableCallback((text: string) => onSend?.(text))
  const insert = useStableCallback((text: string) => onInsert?.(text))
  const report = useStableCallback((message: string) => onError?.(message))
  const pushTheme = useStableCallback(() => {
    // The page has an opaque origin, so there is no origin to name; `channel` is the check.
    // eslint-disable-next-line sonarjs/post-message
    frame.current?.contentWindow?.postMessage(
      { nuphosVisualize: channel, type: 'theme', ...readVisualizeTheme(resolved) },
      '*',
    )
  })

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      const own = frame.current?.contentWindow ?? null

      if (!own || event.source !== own || event.origin !== 'null') return
      const artifact = readArtifactFrameMessage(event.data, channel)

      if (artifact?.type === 'error') return report(artifact.message)
      const message = readVisualizeMessage(event.data, channel)

      if (!message) return
      if (message.type === 'height') return setHeight(clampVisualizeHeight(message.height))
      if (!userIsActingOn(frame.current)) return
      const now = Date.now()

      if (now - lastPrompt.current < PROMPT_GAP_MS) return
      lastPrompt.current = now
      if (message.type === 'send') send(message.text)
      else if (message.type === 'insert') insert(message.text)
      // The app opens it, so it goes to the browser like any other link in a reply.
      else window.open(message.text, '_blank', 'noopener')
    }

    window.addEventListener('message', receive)

    return () => window.removeEventListener('message', receive)
  }, [channel, send, insert, report])

  // Repaint the running page in the new theme instead of reloading it.
  useEffect(() => {
    const id = requestAnimationFrame(pushTheme)

    return () => cancelAnimationFrame(id)
  }, [resolved, pushTheme])

  if (stopped === srcDoc) {
    return (
      <p className="text-[12.5px] text-tertiary">
        {/* The page left its own document, which would run without the sandbox's CSP. */}
        {t('This visualization tried to open another page, so it was stopped.')}
      </p>
    )
  }

  return (
    <PrivateMedia kind="preview" itemKey={html} className="block w-full">
      <iframe
        key={restarts}
        ref={frame}
        name={VISUALIZE_FRAME_NAME}
        title={title}
        aria-label={title}
        srcDoc={srcDoc}
        sandbox={VISUALIZE_FRAME_SANDBOX}
        referrerPolicy="no-referrer"
        data-testid="visualize-frame"
        onLoad={() => {
          // The main process refuses the page's navigations, and the frame then
          // fires load again without leaving its document: the page tried to leave.
          if (loaded.current === drawing) setStopped(srcDoc)
          else {
            loaded.current = drawing
            if (resolved !== initialTheme) pushTheme()
          }
        }}
        style={{ height, colorScheme: resolved }}
        className="block w-full border-0 bg-transparent"
      />
    </PrivateMedia>
  )
}

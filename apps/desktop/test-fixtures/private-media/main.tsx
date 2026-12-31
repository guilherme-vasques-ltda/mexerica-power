// The real chat components with magenta pictures, driven by scripts/mexerica/private-media-frames.mjs.
import '../../src/index.css'

import { StrictMode, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'

const unprotected = new URLSearchParams(location.search).has('unprotected')

window.api = new Proxy(
  {},
  {
    get: (_, name) =>
      String(name).startsWith('on') || String(name).startsWith('claim')
        ? () => () => {}
        : () => new Promise(() => {}),
  },
) as typeof window.api

// The control run: the same pages and steps with neither the stylesheet nor the covers.
if (unprotected) {
  const style = document.createElement('style')

  style.textContent = 'button[aria-label="Show image"] { display: none !important }'
  document.head.append(style)
} else await import('../../src/mexerica/broadcast-mode/privateMedia.css')

const { setBroadcastMode } = await import('../../src/mexerica/broadcast-mode/broadcastStore')
const { useHideAgainOnChange } = await import('../../src/mexerica/broadcast-mode/privateMediaStore')
const { MarkdownImage } = await import('../../src/components/agent/ReplyImage')
const { ImageAttachmentThumb } = await import('../../src/components/agent/panel/messageInline')
const { ImageLightbox } = await import('../../src/components/agent/panel/ImageLightbox')
const { FilePreviewFrame } = await import('../../src/components/agent/artifacts/FilePreviewFrame')

function magenta(width: number, height: number) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const context = canvas.getContext('2d')!

  context.fillStyle = '#ff00ff'
  context.fillRect(0, 0, width, height)

  return canvas.toDataURL('image/png')
}

const IMAGES = [
  { url: magenta(400, 300), fileName: 'one.png' },
  { url: magenta(300, 400), fileName: 'two.png' },
]
const LATER = magenta(320, 200)
const FRAME = '<body style="margin:0;background:#ff00ff;height:100vh"></body>'

const paint = (canvas: HTMLCanvasElement | null) => {
  const context = canvas?.getContext('2d')

  if (!context) return
  context.fillStyle = '#ff00ff'
  context.fillRect(0, 0, 80, 60)
}

export function Harness() {
  const [account, setAccount] = useState('first')
  const [messages, setMessages] = useState<string[]>([])
  const [open, setOpen] = useState<number | null>(null)

  useHideAgainOnChange(account)
  Object.assign(window, {
    harness: {
      addMessage: () => setMessages((current) => [...current, LATER]),
      open: setOpen,
      setMode: setBroadcastMode,
      switchAccount: () => flushSync(() => setAccount('second')),
    },
  })

  return (
    <main data-private-area="" className="flex flex-wrap items-start gap-3 p-3 pt-14">
      <MarkdownImage src={IMAGES[0].url} width={160} height={120} />
      {IMAGES.map((image, index) => (
        <ImageAttachmentThumb
          key={image.fileName}
          size="md"
          url={image.url}
          fileName={image.fileName}
          onOpen={() => setOpen(index)}
        />
      ))}
      <FilePreviewFrame html={FRAME} title="page" className="h-24 w-40" />
      {/* Components nobody has wrapped yet: the stylesheet alone hides them. */}
      <img src={IMAGES[0].url} alt="" className="h-16 w-24" />
      <canvas ref={paint} width={80} height={60} />
      {messages.map((url, index) => (
        <MarkdownImage key={index} src={url} width={160} height={100} />
      ))}
      <ImageLightbox images={IMAGES} index={open} onIndexChange={setOpen} />
    </main>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
)

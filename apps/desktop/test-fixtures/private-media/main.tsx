// The real chat components with magenta pictures, driven by scripts/mexerica/private-media-frames.mjs.
import '../../src/index.css'

import { StrictMode, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'

const query = new URLSearchParams(location.search)
// The control run: the same pages and steps with broadcast mode never on.
const unprotected = query.has('unprotected')

document.documentElement.className = query.get('theme') ?? 'light'
window.api = new Proxy({ apiUrlSync: () => 'https://api.example.test' } as object, {
  get: (api, name) =>
    Reflect.get(api, name) ??
    (String(name).startsWith('on') || String(name).startsWith('claim')
      ? () => () => {}
      : () => new Promise(() => {})),
}) as typeof window.api

await import('../../src/mexerica/broadcast-mode/privateMedia.css')

const { setBroadcastMode } = await import('../../src/mexerica/broadcast-mode/broadcastStore')
const { useHideAgainOnChange } = await import('../../src/mexerica/broadcast-mode/privateMediaStore')
const { MarkdownImage } = await import('../../src/components/agent/ReplyImage')
const { ImageAttachmentThumb } = await import('../../src/components/agent/panel/messageInline')
const { ImageLightbox } = await import('../../src/components/agent/panel/ImageLightbox')
const { FilePreviewFrame } = await import('../../src/components/agent/artifacts/FilePreviewFrame')

const { magenta } = await import('./media')

const IMAGES = [
  { url: magenta(400, 300), fileName: 'one.png' },
  { url: magenta(300, 400), fileName: 'two.png' },
]
const { Extras } = await import('./extras')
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
      setMode: (on: boolean) => {
        if (!unprotected) setBroadcastMode(on)
      },
      // A public picture at low opacity: what the meter has to be able to see.
      faint: (opacity: number) =>
        document.body.append(
          Object.assign(document.createElement('img'), {
            src: IMAGES[0].url,
            style: `position:fixed;right:0;bottom:0;width:80px;height:60px;opacity:${opacity};z-index:9999`,
          }),
        ),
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
      {/* An ancestor whose own visibility takes a while to change must not delay the cover. */}
      <div id="slow" style={{ transition: 'visibility 600ms' }}>
        <MarkdownImage src={IMAGES[1].url} width={90} height={120} />
      </div>
      <Extras />
      <ImageLightbox images={IMAGES} index={open} onIndexChange={setOpen} />
    </main>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
)

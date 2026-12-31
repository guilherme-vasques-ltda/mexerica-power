// Stacks that space their children, with the mode off, measured by private-media-spacing.mjs.
import '../../src/index.css'

import { createRoot } from 'react-dom/client'

window.api = new Proxy(
  {},
  {
    get: (_, name) =>
      String(name).startsWith('on') || String(name).startsWith('claim')
        ? () => () => {}
        : () => new Promise(() => {}),
  },
) as typeof window.api

const { ChatImageProgress } = await import('../../src/mexerica/chat-images/ChatImageProgress')
const { ReviewEditor } = await import('../../src/mexerica/video-review/ReviewEditor')
const { ConclusionImageDialog } =
  await import('../../src/mexerica/conclusion-image/ConclusionImageDialog')

const canvas = Object.assign(document.createElement('canvas'), { width: 200, height: 100 })
const url = canvas.toDataURL('image/png')
const image = await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!)))
const which = new URLSearchParams(location.search).get('case')
const nothing = () => {}

createRoot(document.getElementById('root')!).render(
  which === 'progress' ? (
    <ChatImageProgress
      progress={{ approvalId: 'a', stage: 'rendering_preview', previewUrl: url, elapsedMs: 0 }}
      editing={false}
      onCancel={nothing}
    />
  ) : which === 'review' ? (
    <ReviewEditor
      edit={{ id: 1, time: 1, text: 'note', image } as never}
      change={nothing}
      onSave={nothing}
      busy={false}
      focus={false}
    />
  ) : (
    <ConclusionImageDialog text="Done" stillAllowed={() => true} onClose={nothing} />
  ),
)

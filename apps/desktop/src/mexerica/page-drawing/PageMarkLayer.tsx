import { BrowserCommentBox } from '../../views/browser/BrowserCommentBox'

import { PageDrawing } from './PageDrawing'

import type { usePageComments } from '../prototypes/usePageComments'

// Far below any page, so the box settles at the bottom edge of the drawing.
const BOTTOM = { x: 0, y: 1_000_000, width: 0, height: 0 }

/** What the host draws over the page: the comment box, or the drawing with its note. */
export function PageMarkLayer({
  comments,
  zoom,
}: {
  comments: ReturnType<typeof usePageComments>
  zoom: number
}) {
  const { draft, photo, saving, box, save, cancel, drawn } = comments
  const note = draft && (
    <BrowserCommentBox
      key={photo?.id ?? draft.selector}
      rect={photo ? BOTTOM : draft.rect}
      {...box}
      zoom={photo ? 1 : zoom}
      saving={saving}
      onSave={(text) => void save(text)}
      onCancel={cancel}
    />
  )

  return photo ? (
    <PageDrawing key={photo.id} photo={photo} onDrawn={drawn} onCancel={cancel}>
      {note}
    </PageDrawing>
  ) : (
    note
  )
}

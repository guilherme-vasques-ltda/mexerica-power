// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import {
  captureArea,
  commentModeScript,
  STILL_PICKED_SCRIPT,
  formatComment,
  parsePick,
} from '../../lib/browserAnnotate'
import { capturePhoto } from '../../mexerica/page-drawing/capturePhoto'
import { exitCommentMode, savePicture } from '../../mexerica/page-drawing/pageEffects'

import type { PickedElement } from '../../lib/browserAnnotate'
import type { Photo } from '../../mexerica/page-drawing/capturePhoto'
import type { WebviewTag } from 'electron'
import type { RefObject } from 'react'

/**
 * Comment mode: click an element, write a note next to it, and the note lands
 * in the agent composer with a screenshot of the element. The mode stays on
 * for further comments until the user leaves it.
 */
export function useBrowserComments(
  viewRef: RefObject<WebviewTag | null>,
  onComment?: (text: string, filePaths: string[]) => void,
  onPage?: (
    picked: PickedElement,
    note: string,
    screenshot: ArrayBuffer,
    current: () => boolean,
    /** Ends the mark before the chat it went to opens over this tab. */
    delivered: () => void,
  ) => Promise<boolean>,
) {
  const [active, setActive] = useState(false)
  const [draft, setDraft] = useState<PickedElement | null>(null)
  // Bumped whenever comment mode ends, so a result from an earlier session
  // (or an earlier document) never lands in the current one.
  const session = useRef(0)
  const screenshot = useRef<ArrayBuffer | null>(null)
  const [saving, setSaving] = useState(false)
  const count = useRef(0)
  const penning = useRef(false)
  const drawnAt = useRef('')
  const sendingElement = useRef(false)
  const [drawing, setDrawing] = useState(false)
  const [photo, setPhoto] = useState<(Photo & { session: number }) | null>(null)

  const clear = useCallback(() => {
    session.current += 1
    screenshot.current = null
    penning.current = false
    setActive(false)
    setDraft(null)
    setDrawing(false)
    setPhoto(null)
  }, [])

  const reset = useCallback(() => {
    if (penning.current) toast.error(t('The view changed, so the drawing was discarded.'))
    clear()
  }, [clear])

  /** For changes that leave element comments alone but must never keep a drawing. */
  const discardDrawing = useCallback(() => {
    if (penning.current) reset()
  }, [reset])

  /** A page load in a browser that keeps drawings through subframe loads. */
  const resetPick = useCallback(() => {
    if (!penning.current) clear()
  }, [clear])

  /** The main document moved to another address, as far as the drawing is concerned. */
  const moved = useCallback(
    (url: string) => {
      if (url !== drawnAt.current) discardDrawing()
    },
    [discardDrawing],
  )

  /** The person left: nothing captured or still being sent may follow them. */
  const leave = useCallback(() => {
    if (penning.current) return reset()
    if (!sendingElement.current) return
    clear()
    exitCommentMode(viewRef.current)
  }, [viewRef, reset, clear])

  const stop = () => {
    const drawingOnly = penning.current

    clear()
    if (!drawingOnly) exitCommentMode(viewRef.current)
  }

  const draw = async () => {
    const view = viewRef.current

    if (!view || active || saving) return
    const current = ++session.current

    penning.current = true
    drawnAt.current = view.getURL()
    setActive(true)
    setDrawing(true)
    try {
      const captured = await capturePhoto(view, !!onPage)

      if (current === session.current) setPhoto({ ...captured, session: current })
    } catch (error) {
      if (current !== session.current) return
      toast.apiError(t('Preview failed'), error, { fallback: t('Try again.') })
      clear()
    }
  }

  const drawn = (image: ArrayBuffer) => {
    // An image generated for an earlier photo never enters this one.
    if (photo?.session !== session.current) return
    const { area } = photo

    screenshot.current = image
    setDraft({
      selector: '',
      text: '',
      rect: { x: 0, y: 0, width: area.width, height: area.height },
      drawing: area,
    })
  }

  const arm = (pin?: number) => {
    const view = viewRef.current

    if (!view) return
    const current = session.current

    // Keyboard focus belongs in the page so Esc reaches comment mode.
    view.focus()
    view.executeJavaScript(commentModeScript(pin)).then(
      async (raw: unknown) => {
        if (current !== session.current) return
        const picked = parsePick(raw)

        if (!picked) return stop()
        if (onPage) {
          try {
            const zoom = view.getZoomFactor()
            const image = await view.capturePage(captureArea(picked.rect, zoom))

            if (current !== session.current) return
            if (
              image.isEmpty() ||
              view.getZoomFactor() !== zoom ||
              (await view.executeJavaScript(STILL_PICKED_SCRIPT)) !== true
            )
              throw new Error('Missing target')
            if (current !== session.current) return
            screenshot.current = new Uint8Array(image.toPNG()).buffer
          } catch (error) {
            if (current !== session.current) return
            toast.apiError(t('Preview failed'), error, { fallback: t('Try again.') })

            return stop()
          }
        }
        setDraft(picked)
      },
      () => {
        if (current === session.current) reset()
      },
    )
  }

  const toggle = () => {
    if (active) {
      stop()

      return
    }
    session.current += 1
    setActive(true)
    arm()
  }

  const cancel = () => {
    if (onPage || penning.current) return stop()
    setDraft(null)
    arm()
  }

  const save = async (note: string) => {
    const view = viewRef.current

    if (!view || !draft || saving) return
    const current = session.current

    if (onPage) {
      if (!screenshot.current) return
      const valid = () => session.current === current && view === viewRef.current

      setSaving(true)
      try {
        if (!draft.drawing && (await view.executeJavaScript(STILL_PICKED_SCRIPT)) !== true)
          throw new Error('Missing target')
        if ((await onPage(draft, note, screenshot.current, valid, stop)) && valid()) stop()
      } catch (error) {
        if (valid())
          toast.apiError(t('Could not get the page from the Bot’s Drive'), error, {
            fallback: t('Try again.'),
          })
      } finally {
        setSaving(false)
      }

      return
    }
    if (!onComment || view.getURL().includes('/mexerica-storage/objects/')) return
    if (draft.drawing) return saveDrawing(view.getURL(), draft, note, current)
    if (screenshot.current || sendingElement.current) return
    const n = ++count.current

    sendingElement.current = true
    setSaving(true)
    try {
      const filePaths = await captureElement(view, draft, n)

      if (current !== session.current) return
      onComment(formatComment(n, view.getURL(), draft, note), filePaths)
      setDraft(null)
      arm(n)
    } finally {
      sendingElement.current = false
      setSaving(false)
    }
  }

  const saveDrawing = async (url: string, picked: PickedElement, note: string, current: number) => {
    const image = screenshot.current

    if (!image || !onComment) return
    setSaving(true)
    try {
      const n = ++count.current
      const filePaths = await savePicture(image, `browser-drawing-${String(n)}.png`)

      if (current !== session.current) return
      onComment(formatComment(n, url, picked, note), filePaths)
      clear()
    } catch (error) {
      if (current === session.current)
        toast.apiError(t('Could not save annotated image'), error, { fallback: t('Try again.') })
    } finally {
      setSaving(false)
    }
  }

  return {
    active,
    draft,
    saving,
    drawing,
    photo,
    toggle,
    draw,
    drawn,
    cancel,
    save,
    reset,
    resetPick,
    discardDrawing,
    moved,
    leave,
  }
}

async function captureElement(view: WebviewTag, picked: PickedElement, n: number) {
  try {
    const image = await view.capturePage(captureArea(picked.rect))

    return await savePicture(
      new Uint8Array(image.toPNG()).buffer,
      `browser-comment-${String(n)}.png`,
    )
  } catch {
    // The comment still goes out without its screenshot.
    return []
  }
}

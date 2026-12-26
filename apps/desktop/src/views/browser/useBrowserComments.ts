// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { api } from '../../api'
import {
  captureArea,
  commentModeScript,
  EXIT_COMMENT_MODE_SCRIPT,
  STILL_PICKED_SCRIPT,
  formatComment,
  parsePick,
} from '../../lib/browserAnnotate'

import type { PickedElement } from '../../lib/browserAnnotate'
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

  const reset = useCallback(() => {
    session.current += 1
    screenshot.current = null
    setActive(false)
    setDraft(null)
  }, [])

  const stop = () => {
    void viewRef.current?.executeJavaScript(EXIT_COMMENT_MODE_SCRIPT).catch(() => {})
    reset()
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
    if (onPage) return stop()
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
        if ((await view.executeJavaScript(STILL_PICKED_SCRIPT)) !== true)
          throw new Error('Missing target')
        if ((await onPage(draft, note, screenshot.current, valid)) && valid()) stop()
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
    if (screenshot.current || !onComment || view.getURL().includes('/mexerica-storage/objects/'))
      return
    const n = ++count.current
    const filePaths = await captureElement(view, draft, n)

    if (current !== session.current) return
    onComment(formatComment(n, view.getURL(), draft, note), filePaths)
    setDraft(null)
    arm(n)
  }

  return { active, draft, saving, toggle, cancel, save, reset }
}

async function captureElement(view: WebviewTag, picked: PickedElement, n: number) {
  try {
    const image = await view.capturePage(captureArea(picked.rect))

    return await api.savePastedAttachments({
      files: [
        {
          name: `browser-comment-${String(n)}.png`,
          type: 'image/png',
          bytes: new Uint8Array(image.toPNG()).buffer,
        },
      ],
    })
  } catch {
    // The comment still goes out without its screenshot.
    return []
  }
}

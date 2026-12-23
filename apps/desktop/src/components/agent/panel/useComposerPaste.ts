// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useLayoutEffect, useRef, useState } from 'react'

import { useStableCallback } from '../../../hooks/useStableCallback'
import { t } from '../../../i18n/index.ts'
import { toast } from '../../ui/toast'

import { clipboardFiles, saveClipboardFiles } from './composerClipboard'
import { removePastedTextChip } from './composerPastedText'
import { insertChipIntoEditor } from './composerSerialize'

import type { ComposerSendMode } from './composerMentionChips'
import type { ComposerState } from './useComposerState'

type Paste = {
  id: number
  file: File
  marker?: HTMLElement
  status: 'pending' | 'failed'
  paths?: string[]
}

export type PasteItem = { id: number; name: string; status: Paste['status'] }

type DeferredSend = {
  mode?: ComposerSendMode
  /** The draft as it was when the person asked to send it. */
  draft: string
  settle: (sent: boolean | Promise<boolean>) => void
}

export function useComposerPaste(
  state: ComposerState,
  draftKey: string | undefined,
  readOnly: boolean,
  attach: (paths: string[], marker?: HTMLElement) => void,
  send: (mode?: ComposerSendMode) => boolean | Promise<boolean>,
) {
  // Clipboard reads can finish out of order. Commit them in paste order so
  // image numbers stay aligned with the files sent to the model.
  const pending = useRef<Paste[]>([])
  const nextId = useRef(0)
  const deferred = useRef<DeferredSend | null>(null)
  // One read at a time: two files of the same name saved at once would get the same path.
  const reading = useRef<Promise<unknown>>(Promise.resolve())
  const { pasteItems: items, setPasteItems: setItems } = state

  function refresh() {
    setItems(pending.current.map(({ id, file, status }) => ({ id, name: file.name, status })))
  }
  const [waiting, setWaiting] = useState(false)
  const attachCurrent = useStableCallback(attach)
  const sendCurrent = useStableCallback(send)

  // Read-only mode unmounts the editor just like a draft switch. Never
  // carry a deferred send into a replacement editor.
  useLayoutEffect(() => {
    return () => {
      setItems([])
      cancelSend()
      reading.current = Promise.resolve()
      for (const item of pending.current) item.marker?.remove()
      pending.current = []
    }
  }, [draftKey, readOnly])

  function readDraft() {
    return JSON.stringify([state.readText().trim(), state.readFilePaths()])
  }

  function cancelSend() {
    deferred.current?.settle(false)
    deferred.current = null
    setWaiting(false)
  }

  /** Null with nothing pending. The first send asked for is the one that goes out, once. */
  // eslint-disable-next-line sonarjs/function-return-type
  function defer(mode?: ComposerSendMode): boolean | Promise<boolean> | null {
    if (!pending.current.length) return null
    if (deferred.current || pending.current.some((item) => item.status === 'failed')) return false
    const { promise, resolve } = Promise.withResolvers<boolean>()

    deferred.current = { mode, draft: readDraft(), settle: resolve }
    setWaiting(true)

    return promise
  }

  function drain() {
    // Text or files changed by anything but these pastes: the person has to send again.
    if (deferred.current && deferred.current.draft !== readDraft()) cancelSend()
    while (pending.current.length) {
      const item = pending.current[0]
      const paths = item.paths

      if (!paths) break
      pending.current.shift()

      if (item.marker && !state.ref.current?.contains(item.marker)) {
        cancelSend()
        continue
      }
      attachCurrent(paths, item.marker)
    }
    refresh()
    const intent = deferred.current

    if (!intent) return
    if (pending.current.length) {
      intent.draft = readDraft()

      return
    }
    deferred.current = null
    setWaiting(false)
    intent.settle(sendCurrent(intent.mode))
  }

  async function prepare(item: Paste) {
    try {
      const saved = reading.current.then(() => saveClipboardFiles([item.file]))

      reading.current = saved.catch(() => {})
      const paths = await saved

      if (!pending.current.includes(item)) return
      if (!paths.length) throw new Error('No attachment saved')
      item.paths = paths
    } catch (err) {
      if (!pending.current.includes(item)) return
      item.status = 'failed'
      cancelSend()
      toast.apiError(t('Could not attach files'), err)
    }
    drain()
  }

  function paste(data: DataTransfer) {
    const editor = state.ref.current

    if (!editor) return
    cancelSend()
    for (const file of clipboardFiles(data)) {
      const item: Paste = { id: nextId.current++, file, status: 'pending' }

      if (file.type.startsWith('image/')) {
        const marker = document.createElement('span')

        marker.contentEditable = 'false'
        marker.dataset.pendingImage = ''
        marker.className = 'atlas-mention'
        marker.textContent = '…'
        insertChipIntoEditor(editor, marker)
        item.marker = marker
        state.syncEmpty()
      }
      pending.current.push(item)
      void prepare(item)
    }
    refresh()
  }

  function remove(id: number) {
    cancelSend()
    const item = pending.current.find((entry) => entry.id === id)

    if (item?.marker) removePastedTextChip(item.marker)
    pending.current = pending.current.filter((entry) => entry.id !== id)
    state.syncEmpty()
    drain()
  }

  function retry(id: number) {
    const item = pending.current.find((entry) => entry.id === id)

    if (item?.status !== 'failed') return
    item.status = 'pending'
    refresh()
    void prepare(item)
  }

  function edited() {
    if (!pending.current.length) return
    cancelSend()
    for (const item of pending.current) {
      if (item.marker && !state.ref.current?.contains(item.marker)) remove(item.id)
    }
  }

  return {
    items,
    hasPending: () => pending.current.length > 0,
    failed: items.some((item) => item.status === 'failed'),
    waiting,
    defer,
    paste,
    remove,
    retry,
    edited,
    cancelSend,
  }
}

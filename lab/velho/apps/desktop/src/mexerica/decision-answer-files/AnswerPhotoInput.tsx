// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useLayoutEffect, useRef } from 'react'

import { api } from '../../api'
import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'

import { photoIds, photoMarker, photoSegments, stripPhotoMarkers } from './photoText'

import type { AnswerFile, AnswerFiles } from './useAnswerFiles'
import type { ClipboardEvent, KeyboardEvent, RefObject } from 'react'

type Photos = Pick<AnswerFiles, 'files' | 'paste' | 'remove'>
export type PhotoField = Photos & { index: number }

function read(editor: HTMLElement): string {
  return [...editor.childNodes]
    .map(function visit(node): string {
      if (node.nodeType === Node.TEXT_NODE) return stripPhotoMarkers(node.textContent ?? '')
      if (!(node instanceof HTMLElement) || node.dataset.pasting !== undefined) return ''
      if (node.dataset.answerPhoto) return photoMarker(node.dataset.answerPhoto)

      return [...node.childNodes].map(visit).join('')
    })
    .join('')
}

function chip(file: AnswerFile) {
  const el = document.createElement('span')

  el.dataset.answerPhoto = file.id
  el.contentEditable = 'false'
  el.className = 'atlas-mention'
  el.draggable = false

  return el
}

const previewAttempts = new WeakMap<HTMLElement, string>()

function drawChip(el: HTMLElement, file: AnswerFile, number: number) {
  const label = `${t('Image')} #${String(number)}`

  el.title = file.name
  if (previewAttempts.get(el) !== file.transferId) {
    previewAttempts.set(el, file.transferId)
    el.replaceChildren()
    void api
      .readImageAttachment(file.path)
      .then((thumb) => {
        if (!thumb?.url || !el.isConnected || previewAttempts.get(el) !== file.transferId) return
        const image = document.createElement('img')

        image.alt = ''
        image.draggable = false
        image.className = 'size-4 rounded-sm object-cover'
        image.src = thumb.url
        el.prepend(image)
      })
      .catch(() => undefined)
  }
  const name = el.querySelector('span') ?? el.appendChild(document.createElement('span'))

  name.textContent = label
}

function putCaretAfter(node: Node) {
  const selection = window.getSelection()
  const range = document.createRange()

  range.setStartAfter(node)
  range.collapse(true)
  selection?.removeAllRanges()
  selection?.addRange(range)
}

function reservePosition(editor: HTMLElement, marker: HTMLElement) {
  const selection = window.getSelection()
  const range =
    selection?.rangeCount && editor.contains(selection.getRangeAt(0).commonAncestorContainer)
      ? selection.getRangeAt(0)
      : document.createRange()

  if (!editor.contains(range.commonAncestorContainer)) range.selectNodeContents(editor)
  // Do not lose selected words if reading the clipboard attachment fails.
  range.collapse(false)
  range.insertNode(marker)
  putCaretAfter(marker)
}

/** Whether the caret still waits where pasting left it, right after `marker`. */
function caretWaits(editor: HTMLElement, marker: HTMLElement) {
  const selection = window.getSelection()

  if (document.activeElement !== editor || !selection?.rangeCount || !selection.isCollapsed)
    return false
  const { startContainer, startOffset } = selection.getRangeAt(0)

  return startContainer.childNodes[startOffset - 1] === marker
}

function copySelection(event: ClipboardEvent<HTMLElement>, cut = false) {
  const selection = window.getSelection()

  if (!selection?.rangeCount || selection.isCollapsed) return false
  if (!event.currentTarget.contains(selection.getRangeAt(0).commonAncestorContainer)) return false
  event.preventDefault()
  event.stopPropagation()
  // Rich clipboard HTML would include previews and stable editor identifiers.
  event.clipboardData.setData('text/plain', selection.toString())
  if (cut) selection.deleteFromDocument()

  return true
}

function pasteWords(editor: HTMLElement, text: string) {
  const plain = text.replace(/[\r\n]+/gu, ' ')
  const selection = window.getSelection()

  if (!plain || !selection?.rangeCount) return
  const range = selection.getRangeAt(0)

  if (!editor.contains(range.commonAncestorContainer)) return
  const words = document.createTextNode(plain)

  range.deleteContents()
  range.insertNode(words)
  putCaretAfter(words)
}

export function AnswerPhotoInput({
  field,
  text,
  label,
  photos,
  onText,
  onClick,
  onKeyDown,
}: {
  field: RefObject<HTMLDivElement | null>
  text: string
  label: string
  photos: PhotoField
  onText: (value: string, automatic?: boolean) => void
  onClick?: () => void
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
}) {
  const { index, files, remove, paste } = photos
  const handled = useRef(text)
  const updateText = useStableCallback(onText)
  const localFiles = files.filter((file) => file.index === index && file.inline)

  useLayoutEffect(() => {
    const el = field.current

    if (!el) return
    const byId = new Map(localFiles.map((file) => [file.id, file]))

    if (read(el) !== text) {
      el.replaceChildren(
        ...photoSegments(text).flatMap<Node>((part, at) => {
          if (at % 2 === 0) return [document.createTextNode(part)]
          const file = byId.get(part)

          return file ? [chip(file)] : []
        }),
      )
    }
    const chips = [...el.querySelectorAll<HTMLElement>('[data-answer-photo]')]

    chips.forEach((node, number) => {
      const file = byId.get(node.dataset.answerPhoto ?? '')

      if (file) drawChip(node, file, number + 1)
      else node.remove()
    })
    const next = read(el)

    handled.current = next
    if (next !== text) onText(next, true)
  })

  function changed(el: HTMLElement, automatic?: boolean) {
    const next = read(el)
    const kept = new Set(photoIds(next))

    for (const id of photoIds(handled.current)) if (!kept.has(id)) remove(id)
    handled.current = next
    updateText(next, automatic)
  }

  return (
    <div
      ref={field}
      role="textbox"
      aria-label={label}
      contentEditable
      suppressContentEditableWarning
      data-placeholder={label}
      className="atlas-composer min-w-0 flex-1 whitespace-pre-wrap break-words text-[14.5px] text-main outline-none"
      onClick={(event) => {
        if (
          event.target instanceof Element &&
          !event.target.closest('[data-answer-photo], [data-pasting]')
        )
          onClick?.()
      }}
      onInput={(event) => changed(event.currentTarget)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
        onKeyDown(event)
        if (event.defaultPrevented || event.key !== 'Enter') return
        event.preventDefault()
        event.currentTarget.closest('form')?.requestSubmit()
      }}
      onDrop={(event) => event.preventDefault()}
      onCopy={(event) => copySelection(event)}
      onCut={(event) => {
        if (copySelection(event, true)) changed(event.currentTarget)
      }}
      onPaste={(event) => {
        event.preventDefault()
        event.stopPropagation()
        const el = event.currentTarget
        const marker = document.createElement('span')
        const pending = paste(
          index,
          event.clipboardData,
          () => el.isConnected && el.contains(marker),
        )

        if (!pending) {
          pasteWords(el, event.clipboardData.getData('text/plain'))
          changed(el)

          return
        }
        marker.dataset.pasting = ''
        marker.contentEditable = 'false'
        marker.textContent = t('Uploading…')
        reservePosition(el, marker)
        changed(el, true)
        void pending.then((added) => {
          if (!el.isConnected || !el.contains(marker)) return
          const before = marker.previousSibling?.textContent ?? ''
          const spacing = before && !/\s$/u.test(before) ? ' ' : ''
          const nodes = added.flatMap((file, at) => [
            document.createTextNode(at === 0 ? spacing : ' '),
            chip(file),
          ])

          const waits = caretWaits(el, marker)

          marker.replaceWith(...nodes)
          // Replacing the marker leaves the caret before the photo, and the next words with it.
          if (waits && nodes.length) putCaretAfter(nodes.at(-1)!)
          changed(el, true)
        })
      }}
    />
  )
}

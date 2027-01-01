import { useEffect, useRef } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'

import { useBroadcastModeEnabled } from '../broadcast-mode/broadcastStore'

import { completion } from './phrases'
import { knownPhrases, learnPhrase } from './store'

import type { ComposerSend } from '../../components/agent/panel/composerMentionChips'
import type { ComposerState } from '../../components/agent/panel/useComposerState'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

type Editor = Pick<ComposerState, 'ref' | 'composingRef' | 'readText'>

/** The caret after the last letter of the draft, with nothing selected. */
function caretAtEnd(el: HTMLElement): boolean {
  const selection = window.getSelection()

  if (!selection?.rangeCount || !selection.isCollapsed) return false
  const caret = selection.getRangeAt(0)

  if (!el.contains(caret.endContainer)) return false
  const after = document.createRange()

  after.selectNodeContents(el)
  after.setStart(caret.endContainer, caret.endOffset)

  return after.toString() === ''
}

/**
 * Shows, in grey after the caret, the rest of a phrase the person has sent before (MEP-1772), and
 * learns from what they type themselves. The grey text is drawn by CSS from `data-phrase`: it is
 * never part of the draft, so it cannot be sent, copied or saved.
 */
export function usePhraseCompletion({ ref, composingRef, readText }: Editor, active: boolean) {
  const account = useCurrentUser()?.id
  // Masks cannot cover text drawn by CSS, so nothing is suggested while the screen is shared.
  const sharing = useBroadcastModeEnabled()
  /** The draft while all of it was typed here; null once anything else entered it. */
  const typed = useRef<string | null>('')
  const pasting = useRef(false)
  const dismissed = useRef(false)

  function show(): string {
    const el = ref.current

    if (!el) return ''
    const text = readText()

    if (!text) dismissed.current = false
    const rest =
      active &&
      !sharing &&
      !dismissed.current &&
      !composingRef.current &&
      el.childElementCount === 0 &&
      caretAtEnd(el)
        ? completion(knownPhrases(account), text)
        : ''

    if (!rest) delete el.dataset.phrase
    else if (el.dataset.phrase !== rest) el.dataset.phrase = rest

    return rest
  }
  const latest = useRef({ show, readText })

  useEffect(() => {
    latest.current = { show, readText }
    show()
  })

  useEffect(() => {
    const el = ref.current

    if (!el) return
    const refresh = () => {
      latest.current.show()
    }
    const before = () => {
      const text = latest.current.readText()

      if (text === '') typed.current = ''
      else if (text !== typed.current) typed.current = null
    }
    const input = () => {
      if (pasting.current) typed.current = null
      else if (typed.current !== null) typed.current = latest.current.readText()
    }
    // A paste reaches the editor as if typed, within the same event.
    const paste = () => {
      pasting.current = true
      setTimeout(() => {
        pasting.current = false
      }, 0)
    }
    // The draft also changes without a key: restored, recalled, dictated, cleared.
    const changes = new MutationObserver(refresh)
    const hide = () => delete el.dataset.phrase

    changes.observe(el, { childList: true, characterData: true, subtree: true })
    el.addEventListener('beforeinput', before)
    el.addEventListener('input', input)
    el.addEventListener('paste', paste, true)
    el.addEventListener('drop', paste, true)
    el.addEventListener('compositionstart', hide)
    el.addEventListener('blur', hide)
    document.addEventListener('selectionchange', refresh)

    return () => {
      changes.disconnect()
      el.removeEventListener('beforeinput', before)
      el.removeEventListener('input', input)
      el.removeEventListener('paste', paste, true)
      el.removeEventListener('drop', paste, true)
      el.removeEventListener('compositionstart', hide)
      el.removeEventListener('blur', hide)
      document.removeEventListener('selectionchange', refresh)
    }
  }, [ref, active])

  /** Tab, or the arrow that goes forward in this writing, completes; Esc puts it away until the box is empty again. */
  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): boolean {
    if (!['Tab', 'ArrowRight', 'ArrowLeft', 'Escape'].includes(event.key)) return false
    if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.repeat)
      return false
    const rest = show()

    if (!rest) return false
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl'

    if (event.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) return false
    event.preventDefault()
    if (event.key !== 'Escape') {
      // Entered as if typed: Undo takes it back, and the editor reads it as its own input.
      document.execCommand('insertText', false, rest)
    } else {
      event.stopPropagation()
      dismissed.current = true
    }
    show()

    return true
  }

  /** Learns the draft once it is sent, when the person typed all of it. */
  function learning(send: ComposerSend): ComposerSend {
    return (...sent) => {
      const text = readText()
      const own = active && text !== '' && typed.current === text
      const result = send(...sent)

      if (own)
        Promise.resolve(result)
          .then((accepted) => {
            if (accepted) learnPhrase(account, text)
          })
          .catch(() => {})

      return result
    }
  }

  return { onKeyDown, learning }
}

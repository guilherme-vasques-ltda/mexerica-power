import { useCallback, useState } from 'react'

/** The words in the box, and how many times something put them there for the person to see. */
export function useDraft(onSend: (text: string, back: () => void) => void) {
  const [draft, setDraft] = useState('')
  const [shown, setShown] = useState(0)
  const show = useCallback((put: (kept: string) => string) => {
    setDraft(put)
    setShown((count) => count + 1)
  }, [])

  return {
    draft,
    setDraft,
    shown,
    /** What was not done comes back. Nothing typed since is ever written over. */
    send: (text: string) => onSend(text, () => show((kept) => (kept.trim() ? kept : text))),
    add: useCallback(
      (said: string) => show((kept) => (kept.trim() ? `${kept.trimEnd()} ${said}` : said)),
      [show],
    ),
  }
}

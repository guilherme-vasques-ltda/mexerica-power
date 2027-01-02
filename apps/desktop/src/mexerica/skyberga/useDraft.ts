import { useCallback, useLayoutEffect, useRef, useState } from 'react'

/**
 * The words in the box, and how many times something put them there for the person to see.
 * `asked` is the question in view: what is written is about the one that was there when it began.
 */
export function useDraft(
  onSend: (text: string, back: () => void, about?: string) => void,
  asked?: string,
) {
  const [draft, setDraft] = useState('')
  const about = useRef<string>(undefined)
  const empty = !draft.trim()

  useLayoutEffect(() => {
    about.current = empty ? undefined : asked
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only what was asked when it began
  }, [empty])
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
    send: (text: string) =>
      onSend(text, () => show((kept) => (kept.trim() ? kept : text)), about.current),
    add: useCallback(
      (said: string) => show((kept) => (kept.trim() ? `${kept.trimEnd()} ${said}` : said)),
      [show],
    ),
  }
}

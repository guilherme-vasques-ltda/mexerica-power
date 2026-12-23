// What the model hears when the driver stops an input because the desktop changed under it
// (MEP-1926). Typing is cut as when a file name field opens its list of suggestions: the way on is
// to set the field. A key is refused when the focus was still moving. It is never sent again from
// here, because only a look tells whether it had an effect.
import type { Action } from './cua-lock.ts'

const CUTS = [
  {
    tools: ['type_text'],
    said: 'desktop changed after target validation',
    next: 'Something opened while the text went in, such as a list of suggestions, so part of it may be there. Read the window again and put the whole text in that field with set_value, which replaces what it has.',
  },
  {
    tools: ['hotkey', 'press_key'],
    said: 'focus moved away from the guarded window',
    next: 'The focus moved while the key was going in, so it probably had no effect. List the windows and read this one again. Send the key once more only if nothing changed.',
  },
]

export function inputCut<T extends { content: unknown[]; isError?: boolean }>(
  actions: readonly Action[],
  done: T,
): T {
  if (!done.isError) return done
  const said = JSON.stringify(done.content)
  const cut = CUTS.find(
    (one) => said.includes(one.said) && actions.some(({ tool }) => one.tools.includes(tool)),
  )

  return cut ? { ...done, content: [...done.content, { type: 'text', text: cut.next }] } : done
}

// What the model hears when the driver stops typing because the desktop changed under it, as when
// a file name field opens its list of suggestions (MEP-1926). The way on is to set the field.
import type { Action } from './cua-lock.ts'

const CUT = 'desktop changed after target validation'
const NEXT =
  'Something opened while the text went in, such as a list of suggestions, so part of it may be there. Read the window again and put the whole text in that field with set_value, which replaces what it has.'

export function typingCut<T extends { content: unknown[]; isError?: boolean }>(
  actions: readonly Action[],
  done: T,
): T {
  const cut =
    done.isError &&
    actions.some(({ tool }) => tool === 'type_text') &&
    JSON.stringify(done.content).includes(CUT)

  return cut ? { ...done, content: [...done.content, { type: 'text', text: NEXT }] } : done
}

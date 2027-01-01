import { nameChip } from '../../components/agent/panel/composerMentionChips'

/** Puts a mention at the end of the message being written, as picking it in the `@` menu does. */
export function mentionInComposer(composer: HTMLElement | null, name: string, id: string) {
  const editor = composer?.querySelector<HTMLElement>('[contenteditable="true"]')

  if (!editor) return
  const after = document.createTextNode(' ')

  if (editor.textContent && !/\s$/u.test(editor.textContent)) editor.append(' ')
  editor.append(nameChip(name, id), after)
  editor.focus()
  window.getSelection()?.collapse(after, 1)
  editor.dispatchEvent(new InputEvent('input', { bubbles: true }))
}

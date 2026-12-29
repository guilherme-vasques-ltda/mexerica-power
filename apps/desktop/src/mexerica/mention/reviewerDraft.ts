import { mentionedModelHint, modelChip } from './modelHint.ts'

export type ReviewDraft = { model: string; label: string; runtimeId: string }

export function parseReviewDraft(value: unknown): ReviewDraft | undefined {
  if (!value || typeof value !== 'object') return
  const { model, label, runtimeId } = value as Partial<ReviewDraft>

  if (
    !model ||
    !label ||
    !runtimeId ||
    [model, label, runtimeId].some((v) => typeof v !== 'string')
  )
    return

  return { model, label, runtimeId }
}

export function readReviewDraft(editor: HTMLElement | null) {
  const hint = mentionedModelHint(editor)

  if (!hint?.required) return

  return parseReviewDraft(hint)
}

export function restoreReviewDraft(editor: HTMLElement, draft: ReviewDraft) {
  const chip = modelChip({
    value: draft.model,
    label: draft.label,
    runtimeId: draft.runtimeId,
    provider: '',
    required: true,
  })
  const label = chip.textContent ?? ''
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT)

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const offset = node.textContent?.indexOf(label) ?? -1

    if (offset < 0 || node.parentElement?.closest('[contenteditable=false]')) continue
    const range = document.createRange()

    range.setStart(node, offset)
    range.setEnd(node, offset + label.length)
    range.deleteContents()
    range.insertNode(chip)

    return
  }
  editor.append(document.createTextNode(' '), chip)
}

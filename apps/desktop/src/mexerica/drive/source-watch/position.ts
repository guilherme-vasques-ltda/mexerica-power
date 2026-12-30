import type { WatchProposal } from './contract'

export function locateWatchExcerpt(
  { offset, original, version, sequence }: WatchProposal,
  dirty: boolean,
  head: { version: number; sequence?: number },
  area: () => HTMLTextAreaElement | null,
  showText: () => void,
) {
  if (dirty || version !== head.version || sequence !== head.sequence) return false
  showText()
  requestAnimationFrame(() => {
    const field = area()

    if (!field || field.value.slice(offset, offset + original.length) !== original) return
    field.focus()
    field.setSelectionRange(offset, offset + original.length)
  })

  return true
}

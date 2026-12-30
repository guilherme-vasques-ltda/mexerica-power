import type { WatchProposal } from './contract'

export function revealWatchExcerpt(
  area: () => HTMLTextAreaElement | null,
  { offset, original }: WatchProposal,
) {
  requestAnimationFrame(() => {
    const field = area()

    if (!field || field.value.slice(offset, offset + original.length) !== original) return
    field.focus()
    field.setSelectionRange(offset, offset + original.length)
  })
}

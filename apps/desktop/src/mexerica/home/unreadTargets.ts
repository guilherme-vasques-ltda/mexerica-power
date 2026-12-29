export type Direction = 'above' | 'below'

export function unreadTargets(list: HTMLElement) {
  const bounds = list.getBoundingClientRect()
  const targets: Partial<Record<Direction, HTMLElement>> = {}
  let above = -Infinity
  let below = Infinity

  for (const row of list.querySelectorAll<HTMLElement>('[data-unread-target]')) {
    const rect = row.getBoundingClientRect()

    if (!rect.height || !rect.width || !bounds.height) continue
    if (rect.bottom <= bounds.top && rect.bottom > above) {
      targets.above = row
      above = rect.bottom
    }
    if (rect.top >= bounds.bottom && rect.top < below) {
      targets.below = row
      below = rect.top
    }
  }

  return targets
}

import type { TipId, WaitingTip } from './tips.ts'

export function pickTip(
  tips: readonly WaitingTip[],
  available: readonly TipId[],
  dismissed: ReadonlySet<string>,
  random: () => number = Math.random,
): WaitingTip | undefined {
  const open = tips.filter((tip) => available.includes(tip.id) && !dismissed.has(tip.id))

  return open[Math.floor(random() * open.length)]
}

const given = new Map<string, TipId>()
const KEPT = 200

/**
 * One tip for each answer: the wait keeps the tip it was first given, so coming back shows
 * the same one and closing it does not bring another.
 */
export function tipForWait(
  key: string,
  tips: readonly WaitingTip[],
  available: readonly TipId[],
  dismissed: ReadonlySet<string>,
): WaitingTip | undefined {
  let id = given.get(key)

  if (!id) {
    id = pickTip(tips, available, dismissed)?.id
    if (!id) return undefined
    if (given.size >= KEPT) given.delete(given.keys().next().value!)
    given.set(key, id)
  }
  if (!available.includes(id) || dismissed.has(id)) return undefined

  return tips.find((tip) => tip.id === id)
}

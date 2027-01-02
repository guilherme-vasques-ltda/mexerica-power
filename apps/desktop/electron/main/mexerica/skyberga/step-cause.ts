// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Why a step did not find its control, as the window says after it: the Agent is told, so that it
// does not try the same again. It changes nothing of what may be pressed.
import { aimFor } from './aim.ts'
import { norm } from './named-alike.ts'

import type { AxSnapshot } from './ax-resolver.ts'

/**
 * `gone`: no control has that name. `alike`: several do, and nothing told them apart. `off`: it is
 * there and turned off. `other_role`: what has that name is another kind of control. `covered`:
 * something the app opened is over it.
 */
export type StepCause = 'gone' | 'alike' | 'off' | 'other_role' | 'covered'

type Node = AxSnapshot['nodes'][number]

const OPENED = /^AX(?:Sheet|Dialog|Popover)$/u

/** Whether something the app opened, which does not hold it, is over the middle of it. */
function isCovered(nodes: readonly Node[], { index, frame }: Node) {
  if (!frame) return false
  const byIndex = new Map(nodes.map((node) => [node.index, node]))
  const holders = new Set<number>()

  for (let at = byIndex.get(index); at && !holders.has(at.index);) {
    holders.add(at.index)
    at = at.parent_index === null ? undefined : byIndex.get(at.parent_index)
  }
  const x = frame.x + frame.width / 2
  const y = frame.y + frame.height / 2

  return nodes.some(
    ({ role, index: one, frame: over }) =>
      OPENED.test(role) &&
      !holders.has(one) &&
      !!over &&
      x >= over.x &&
      x < over.x + over.width &&
      y >= over.y &&
      y < over.y + over.height,
  )
}

/** Undefined when the window does not say, as when it was not read to its end. */
export function causeIn(
  window: Pick<AxSnapshot, 'nodes' | 'cut'>,
  role: string,
  label: string,
): StepCause | undefined {
  const { nodes, cut } = window
  // The name alone, without what the list added to tell it apart.
  const wanted = norm(label.split(' › ')[0]!)

  if (!wanted) return
  const named = nodes.filter((node) =>
    [node.label, node.title, node.description].some((name) => !!name && norm(name) === wanted),
  )
  const same = named.filter((node) => node.role === role)
  const on = same.filter(({ enabled }) => enabled !== false)
  const aim = aimFor(window, role, label)

  if (aim === 'many') return 'alike'
  if (aim) return on.length === 1 && isCovered(nodes, on[0]!) ? 'covered' : undefined
  if (on.length) return cut ? undefined : 'gone'
  if (same.length) return 'off'
  if (cut) return

  return named.some(({ enabled }) => enabled !== false) ? 'other_role' : 'gone'
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { sameSurface } from './surface-policy.ts'
import { ordinaryShortcut, unmarkedMailShortcut } from './work-step.ts'

import type { AxSnapshot } from './ax-resolver.ts'
import type { Place } from './step-place.ts'
import type { Sight } from './window-view.ts'
import type { WorkStep } from './work-step.ts'

export const TEXT_EDIT = 'com.apple.TextEdit'

export const isTextEditSaveSheet = (snapshot: AxSnapshot) =>
  snapshot.bundleId === TEXT_EDIT && asksForName(snapshot)

/** Whether the panel of macOS that asks where to save, and under which name, is open. */
export function asksForName({ nodes }: Pick<AxSnapshot, 'nodes'>) {
  const sheets = nodes.filter(({ role }) => role === 'AXSheet')
  const fields = nodes.filter(({ automation_id }) => automation_id === 'saveAsNameTextField')
  const field = fields[0]

  if (
    sheets.length !== 1 ||
    fields.length !== 1 ||
    field?.role !== 'AXTextField' ||
    field.enabled === false
  )
    return false
  const byIndex = new Map(nodes.map((node) => [node.index, node]))
  let parent = field.parent_index

  for (let depth = 0; parent !== null && depth < 64; depth++) {
    if (parent === sheets[0]!.index) return true
    parent = byIndex.get(parent)?.parent_index ?? null
  }

  return false
}

export async function bindDesktopShortcut(
  steps: WorkStep[],
  index: number,
  bind: () => Place | null,
  look: () => Promise<Sight | null>,
) {
  const at = steps.findIndex(({ step }, i) => i >= index && step?.action !== 'type_text')
  const key = steps[at]

  if (key?.direct?.action !== 'keys' || key.chooseDesktop || !unmarkedMailShortcut(key))
    return false
  const place = bind()

  if (place?.window.bundleId !== TEXT_EDIT) return false
  const sight = await look()

  if (
    !sight?.saveSheet ||
    !sameSurface(sight.window, place.window) ||
    (place.content && sight.content !== place.content)
  )
    return false

  steps[at] = { ...ordinaryShortcut(key, key.direct), chooseDesktop: true }

  return true
}

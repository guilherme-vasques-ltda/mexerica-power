// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The single gate of what may be saved and run again: used when saving, editing, reading from disk
// and right before running.
import { isSavedStep } from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import { careOf } from '../careful-labels.ts'
import { confirmReason } from '../confirm-policy.ts'
import { menuPath } from '../live-keys.ts'
import { paysNow } from '../pay-labels.ts'
import { DRAFT_SHORTCUTS, MAX_WORK_STEPS, readWorkSteps, returns, saves } from '../work-step.ts'

import { cleanUrl, hasSecret } from './secrets.ts'

import type { SavedStep, Unsavable } from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { WorkStep } from '../work-step.ts'

/** What the step engine tells of one step, read in the list it is part of. */
const ends = (step: WorkStep) =>
  step.ends !== null ||
  (returns(step.direct) && !step.stays) ||
  Boolean(step.saveAs) ||
  (saves(step) && Boolean(step.recipient)) ||
  (step.direct?.action === 'keys' && DRAFT_SHORTCUTS.includes(step.direct.keys))

/** What a press on a button or a menu item would meet, beyond what the engine marks. */
function pressed(step: SavedStep): Unsavable | null {
  const item = step.action === 'menu' ? menuPath(step.menu).at(-1)! : undefined
  const label = item ?? ('label' in step ? step.label : undefined)

  if (!label || step.action === 'scroll') return null
  const lock = confirmReason({ role: 'role' in step ? step.role : 'AXMenuItem', label })

  if (lock === 'payment' || (item && paysNow(item, false))) return 'ends'
  if (lock) return 'secret'
  if (step.action === 'type') return null
  const care = careOf(label.normalize('NFKC').toLowerCase())

  return care.trashes && !care.denies && !care.undoes ? 'ends' : null
}

/** Why these steps cannot be saved or run, or null when they can. */
export function unsavable(steps: readonly SavedStep[]): Unsavable | null {
  if (!steps.length) return 'nothing'
  if (steps.length > MAX_WORK_STEPS || !steps.every(isSavedStep)) return 'other'
  if (hasSecret(steps)) return 'secret'
  const parsed = readWorkSteps(steps.filter(({ action }) => action !== 'volume'))

  if (!parsed) return 'other'
  if (parsed.some(ends)) return 'ends'

  return steps.map(pressed).find(Boolean) ?? null
}

/** The step rebuilt from its parsed parts, so nothing else the Bot wrote is kept. */
// eslint-disable-next-line sonarjs/function-return-type -- A step, or why there is none.
function rebuilt({ direct, selector, step }: WorkStep): SavedStep | Unsavable {
  if (direct) {
    switch (direct.action) {
      case 'open_app':
      case 'switch_app':
        return { action: 'open_app', app: direct.app }
      case 'open_url': {
        const url = cleanUrl(direct.url)

        return url ? { action: 'open_url', url } : 'secret'
      }
      case 'keys':
        return { action: 'keys', keys: direct.keys }
      case 'menu':
        return { action: 'menu', menu: direct.menu }
      case 'window_scroll':
        return { action: 'window_scroll', direction: direct.direction, amount: direct.amount }
      case 'move_file':
      case 'name_text':
        return 'other'
    }
  }
  const { role, redactedLabel: label } = selector

  if (step.action === 'scroll')
    return {
      action: 'scroll',
      role,
      label,
      direction: step.args.direction,
      amount: step.args.amount,
    }
  if (step.action === 'type_text')
    return { action: 'type', role, ...(label && { label }), text: step.args.text }
  if (step.args.to) return 'other'
  const button = step.args.button
  const action = button === 'left' ? 'click' : button === 'double' ? 'double_click' : 'right_click'

  return { action, role, label }
}

// eslint-disable-next-line sonarjs/function-return-type -- A step, or why there is none.
export function toSaved(step: WorkStep): SavedStep | Unsavable {
  if (step.keepsGoing) return 'other'
  if (ends(step)) return 'ends'
  const saved = rebuilt(step)

  return typeof saved !== 'string' && hasSecret([saved]) ? 'secret' : saved
}

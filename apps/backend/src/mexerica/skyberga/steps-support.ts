// What a list may ask of this computer, by what its Mexerica says it can do.
import { replacementProblem } from './steps-request'

const NEWER_ACTIONS = new Set<unknown>(['double_click', 'drag', 'menu'])
const FILE_ACTIONS = new Set<unknown>(['move_file'])
const FILE_TEXT_ACTIONS = new Set<unknown>(['find_files', 'read_file', 'write_file'])
const SETTING_ACTIONS = new Set<unknown>(['mac_setting'])
const WINDOW_ACTIONS = new Set<unknown>(['switch_window'])
const SEEN_ACTIONS = new Set<unknown>(['see_window', 'click_seen'])

/** Of click_seen alone. */
export const SEEN_FIELDS = {
  picture: {
    type: 'string',
    description: 'For click_seen: the id that came with the picture.',
  },
  x: {
    type: 'integer',
    minimum: 0,
    maximum: 1000,
    description: 'For click_seen: from the left edge of the picture (0) to the right (1000).',
  },
  y: {
    type: 'integer',
    minimum: 0,
    maximum: 1000,
    description: 'For click_seen: from the top edge of the picture (0) to the bottom (1000).',
  },
  sees: {
    type: 'string',
    maxLength: 200,
    description: 'For click_seen: in a few words, what is at that place and what it does.',
  },
  risky: {
    type: 'boolean',
    description:
      'For click_seen, always: true when the place may send, pay, delete, approve or refuse something, also when you are not sure what it does. false only when you know it does none of these.',
  },
} as const

export type Support = {
  pointer?: boolean
  files?: boolean
  fileTexts?: boolean
  settings?: boolean
  windows?: boolean
  replaceText?: boolean
  seesWindow?: boolean
}

/** Whether it knows this action. */
export const supports = (device: Support, action: string) =>
  (device.pointer || !NEWER_ACTIONS.has(action)) &&
  (device.files || !FILE_ACTIONS.has(action)) &&
  (device.fileTexts || !FILE_TEXT_ACTIONS.has(action)) &&
  (device.settings || !SETTING_ACTIONS.has(action)) &&
  (device.windows || !WINDOW_ACTIONS.has(action)) &&
  (device.seesWindow || !SEEN_ACTIONS.has(action))

/** Why none of the list may run there. Null when all of it may. */
export function unsupported(
  device: Support,
  steps: readonly (Record<string, unknown> | null)[],
): string | null {
  if (!device.pointer && steps.some((step) => NEWER_ACTIONS.has(step?.action)))
    return 'Nothing ran. This computer does not support double_click, drag or menu. Use the other actions.'
  const replacement = replacementProblem(steps, device.replaceText)

  if (replacement) return replacement
  if (!device.files && steps.some((step) => FILE_ACTIONS.has(step?.action)))
    return 'Nothing ran. This computer does not support move_file. Use the other actions.'
  if (!device.fileTexts && steps.some((step) => FILE_TEXT_ACTIONS.has(step?.action)))
    return 'Nothing ran. This computer does not support find_files, read_file and write_file. Use the other actions.'
  if (!device.settings && steps.some((step) => SETTING_ACTIONS.has(step?.action)))
    return 'Nothing ran. Skyberga cannot change settings on this computer. Tell the person this one is theirs to change.'
  if (!device.windows && steps.some((step) => WINDOW_ACTIONS.has(step?.action)))
    return 'Nothing ran. This computer does not support switch_window. Use the other actions.'
  if (steps.some((step) => step?.action === 'click_seen' && typeof step.risky !== 'boolean'))
    return 'Nothing ran. Say risky, true or false, in click_seen.'
  if (!device.seesWindow && steps.some((step) => SEEN_ACTIONS.has(step?.action)))
    return (
      'Nothing ran. This computer does not show its window. Use the names on screen, and tell the ' +
      'person what has no name.'
    )

  return null
}

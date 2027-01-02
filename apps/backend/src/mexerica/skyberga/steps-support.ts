// What a list may ask of this computer, by what its Mexerica says it can do.
const NEWER_ACTIONS = new Set<unknown>(['double_click', 'drag', 'menu'])
const FILE_ACTIONS = new Set<unknown>(['move_file'])
const SETTING_ACTIONS = new Set<unknown>(['mac_setting'])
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
} as const

export type Support = {
  pointer?: boolean
  files?: boolean
  settings?: boolean
  replaceText?: boolean
  seesWindow?: boolean
}

/** Whether it knows this action. */
export const supports = (device: Support, action: string) =>
  Boolean(
    (device.pointer || !NEWER_ACTIONS.has(action)) &&
    (device.files || !FILE_ACTIONS.has(action)) &&
    (device.settings || !SETTING_ACTIONS.has(action)) &&
    (device.seesWindow || !SEEN_ACTIONS.has(action)),
  )

/** Why none of the list may run there. Null when all of it may. */
export function unsupported(
  device: Support,
  steps: ({ action?: unknown; replace?: unknown } | null | undefined)[],
): string | null {
  if (!device.pointer && steps.some((step) => NEWER_ACTIONS.has(step?.action)))
    return 'Nothing ran. This computer does not support double_click, drag or menu. Use the other actions.'
  if (
    steps.some(
      (step) =>
        step &&
        Object.hasOwn(step, 'replace') &&
        (!device.replaceText || step.action !== 'type' || step.replace !== true),
    )
  )
    return 'Nothing ran. Only a type on Windows takes replace. Leave it out here.'
  if (!device.files && steps.some((step) => FILE_ACTIONS.has(step?.action)))
    return 'Nothing ran. This computer does not support move_file. Use the other actions.'
  if (!device.settings && steps.some((step) => SETTING_ACTIONS.has(step?.action)))
    return 'Nothing ran. Skyberga cannot change settings on this computer. Tell the person this one is theirs to change.'
  if (!device.seesWindow && steps.some((step) => SEEN_ACTIONS.has(step?.action)))
    return (
      'Nothing ran. This computer does not show its window. Use the names on screen, and tell the ' +
      'person what has no name.'
    )

  return null
}

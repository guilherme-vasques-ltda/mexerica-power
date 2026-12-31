import { createContext } from 'react'

import { localSwitch } from '../project-workspaces/local-switch'

/** Whether this device shows every setting. It starts in the Simple mode. */
export const completeSettings = localSwitch('mexerica.settings.complete', false)

/**
 * Whether the less used options show without asking. Settings turns this off, except on a page
 * the person reached by looking for something in it; the same parts used elsewhere show whole.
 */
export const OptionsShown = createContext(true)

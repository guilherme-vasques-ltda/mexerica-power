import { createContext } from 'react'

import type { SidebarSlot } from '../../app/workspace/sidebarSlot'

/**
 * The window's top bar slot (`WindowWithTopBar`), the second one beside the
 * sidebar's. A context of its own, with a stable value, so a component handing
 * the bar over does not re-render on every pane focus change.
 */
export const TopBarSlotContext = createContext<SidebarSlot | null>(null)

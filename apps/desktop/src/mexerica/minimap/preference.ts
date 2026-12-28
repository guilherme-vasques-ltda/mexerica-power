import { localSwitch } from '../project-workspaces/local-switch.ts'

export const CONTENT_MINIMAP_KEY = 'mexerica.minimap.enabled'

const contentMinimap = localSwitch(CONTENT_MINIMAP_KEY)

export const setContentMinimapEnabled = contentMinimap.set

/** The local map switch: on unless this device turned it off. */
export const useContentMinimapEnabled = contentMinimap.use

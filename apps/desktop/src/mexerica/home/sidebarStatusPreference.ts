import { localSwitch } from '../project-workspaces/local-switch.ts'

export const SIDEBAR_STATUS_COUNTERS_KEY = 'mexerica.sidebar.statusCounters'

const statusCounters = localSwitch(SIDEBAR_STATUS_COUNTERS_KEY)

export const setSidebarStatusCounters = statusCounters.set

/** The local switch: counters in the sidebar are on unless this device turned them off. */
export const useSidebarStatusCounters = statusCounters.use

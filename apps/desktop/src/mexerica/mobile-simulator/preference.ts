import { localSwitch } from '../project-workspaces/local-switch.ts'

export const MOBILE_SIMULATOR_KEY = 'mexerica.mobileSimulator'

const mobileSimulator = localSwitch(MOBILE_SIMULATOR_KEY)

export const setMobileSimulatorEnabled = mobileSimulator.set

/** The local switch: the Mobile simulator menu entry is on unless this device turned it off. */
export const useMobileSimulatorEnabled = mobileSimulator.use

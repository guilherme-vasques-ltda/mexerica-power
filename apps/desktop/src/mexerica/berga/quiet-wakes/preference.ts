import { localSwitch } from '../../project-workspaces/local-switch.ts'

/** Whether Berga's background wakes fold into one line on this device. On until turned off. */
export const { set: setQuietWakes, use: useQuietWakes } = localSwitch('mexerica.berga.quietWakes')

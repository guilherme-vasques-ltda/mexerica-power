import { localSwitch } from '../project-workspaces/local-switch.ts'

export const WHERE_YOU_LEFT_OFF_KEY = 'mexerica.whereYouLeftOff.shown'

const whereYouLeftOff = localSwitch(WHERE_YOU_LEFT_OFF_KEY)

export const setWhereYouLeftOff = whereYouLeftOff.set

/** The local switch: the card is on unless this device turned it off. */
export const useWhereYouLeftOffOn = whereYouLeftOff.use

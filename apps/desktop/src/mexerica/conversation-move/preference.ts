import { localSwitch } from '../project-workspaces/local-switch.ts'

export const CARRY_FILES_SETTING_KEY = 'mexerica.conversationMove.carryFiles'

const carryFiles = localSwitch(CARRY_FILES_SETTING_KEY)

export const readCarryFilesSetting = carryFiles.read
export const setCarryFilesSetting = carryFiles.set

/** On unless this computer turned it off. */
export const useCarryFilesSetting = carryFiles.use

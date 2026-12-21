import { localSwitch } from './local-switch.ts'

export const BOT_FIX_KEY = 'mexerica.worktree.botFix'

const botFix = localSwitch(BOT_FIX_KEY)

export const readBotFixEnabled = botFix.read
export const setBotFixEnabled = botFix.set

/** The local "Ask the Bot to fix" switch: on unless this device turned it off. */
export const useBotFixEnabled = botFix.use

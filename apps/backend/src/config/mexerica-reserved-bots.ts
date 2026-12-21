import { bool } from './env'

/**
 * Reserved Bots (MEP-1574, slice 9): a Bot its owner keeps apart from every other Bot.
 * Off unless the operator sets it. The protection of a Bot already reserved never depends
 * on this switch: it only gates turning the mode on and creating the OIncognito model.
 */
export type MexericaReservedBotsSettings = {
  enabled: boolean
}

export function mexericaReservedBotsConfig(): MexericaReservedBotsSettings {
  return { enabled: bool('MEXERICA_RESERVED_BOTS', false) }
}

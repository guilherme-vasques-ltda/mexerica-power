import { BERGA_NAME } from '../berga/name.ts'

import type { DeviceAppId } from './contract.ts'

export type PickerBot = {
  sessionId: string
  title: string
  avatar?: string
  avatarBackground?: string
  /** Skyberga's own chat, offered only for these apps and only on the computer it is on. */
  skyberga?: readonly DeviceAppId[]
}

export const offeredFor = (app: DeviceAppId) => (bot: PickerBot) =>
  !bot.skyberga || bot.skyberga.includes(app)

export const skybergaRow = (sessionId: string): PickerBot => ({
  sessionId,
  title: 'Skyberga',
  skyberga: ['reminders', 'calendar', 'notes'],
})

/** The picker's Bots: the person's Berga first, when it works as a Bot, then their own Bots. */
export function pickerBots(bots: PickerBot[], berga: string | undefined): PickerBot[] {
  if (!berga) return bots

  return [{ sessionId: berga, title: BERGA_NAME }, ...bots.filter((b) => b.sessionId !== berga)]
}

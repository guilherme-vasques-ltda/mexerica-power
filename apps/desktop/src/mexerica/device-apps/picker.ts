import { BERGA_NAME } from '../berga/name.ts'

export type PickerBot = {
  sessionId: string
  title: string
  avatar?: string
  avatarBackground?: string
}

/** The picker's Bots: the person's Berga first, when it works as a Bot, then their own Bots. */
export function pickerBots(bots: PickerBot[], berga: string | undefined): PickerBot[] {
  if (!berga) return bots

  return [{ sessionId: berga, title: BERGA_NAME }, ...bots.filter((b) => b.sessionId !== berga)]
}

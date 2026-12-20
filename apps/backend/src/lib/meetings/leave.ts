import { resolveMeetingBotCredentials } from './bot-store'
import { leaveMeeting } from './recall'

export async function leaveMeetingByBotId(botId: string): Promise<void> {
  const creds = await resolveMeetingBotCredentials(botId)

  if (creds) await leaveMeeting(botId, creds)
  else await leaveMeeting(botId)
}

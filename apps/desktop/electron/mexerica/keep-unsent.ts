// The chat stream hands over a message its connection dropped before the server answered
// (MEP-725). Registered by offline-outbox-channels.ts, so the stream stays free of its storage.
import type { SignedIn } from '../account-request.ts'
import type { StartChatArgs } from '../agent/chat-shared.ts'

type Keep = (account: SignedIn, args: StartChatArgs, teamId: string) => Promise<boolean>

let keep: Keep | undefined

export function onUnsentMessage(handler: Keep) {
  keep = handler
}

/** Whether this device now holds the message and sends it by itself. */
export async function keepUnsentMessage(
  account: SignedIn,
  args: StartChatArgs,
  teamId: string | undefined,
): Promise<boolean> {
  if (!args.keepUnsent || !teamId || !keep) return false

  return keep(account, args, teamId).catch(() => false)
}

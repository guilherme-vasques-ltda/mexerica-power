// The chat stream hands over a message its connection dropped before the server answered
// (MEP-725), or that the AI (MEP-1866) or a stopping server could not take yet. Registered by offline-outbox-channels.ts, so the stream stays free of its storage.
import type { SignedIn } from '../account-request.ts'
import type { StartChatArgs } from '../agent/chat-shared.ts'

/** `unanswered`: it may have arrived. The others: refused, so it did not. */
type Unsent = 'unanswered' | 'busy' | 'draining' | 'turned-away'
type Keep = (
  account: SignedIn,
  args: StartChatArgs,
  teamId: string,
  why: Unsent,
) => Promise<boolean>

let keep: Keep | undefined

export function onUnsentMessage(handler: Keep) {
  keep = handler
}

/** Whether this device now holds the message and sends it by itself. */
export async function keepUnsentMessage(
  account: SignedIn,
  args: StartChatArgs,
  teamId: string | undefined,
  why: Unsent = 'unanswered',
): Promise<boolean> {
  if (!args.keepUnsent || !teamId || !keep) return false

  return keep(account, args, teamId, why).catch(() => false)
}

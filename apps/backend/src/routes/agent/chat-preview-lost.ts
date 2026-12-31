// Tells the caller of a turn whose connection dropped how to send its prompt again.
import { requeueUnsent } from './chat-preview-run'

import type { PreviewChatTurnArgs, queuedHandOff } from './chat-preview-run'
import type { PendingUserMessage } from '@/lib/agent/pending-messages'

export async function reportLostPrompt(
  args: PreviewChatTurnArgs,
  handOff: Pick<ReturnType<typeof queuedHandOff>, 'take'>,
  prompt: { id: string; sentAt: Date; carried: PendingUserMessage[] },
): Promise<void> {
  if (!args.onPromptLost) return
  // The send leaves the queue now, so putting it back later makes the only copy. One its sender took
  // back stays gone.
  const theirs = !args.direct && Boolean(args.queued) && !(await handOff.take())
  const turn = theirs ? { ...args, queued: undefined } : args

  args.onPromptLost({
    id: prompt.id,
    sentAt: prompt.sentAt,
    putBack: async () =>
      (await requeueUnsent(turn, prompt.carried, [], false, undefined, true)) || theirs,
  })
}

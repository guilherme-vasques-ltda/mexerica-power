// Tells the caller of a turn whose connection dropped how to send its prompt again.
import { requeueUnsent } from './chat-preview-run'

import type { PreviewChatTurnArgs, queuedHandOff } from './chat-preview-run'
import type { LostPrompt } from '@/lib/agent/lost-prompt'
import type { PendingUserMessage } from '@/lib/agent/pending-messages'

export async function reportLostPrompt(
  args: PreviewChatTurnArgs,
  handOff: Pick<ReturnType<typeof queuedHandOff>, 'take'>,
  prompt: Pick<LostPrompt, 'id' | 'sentAt' | 'sentTo' | 'askAgain'> & {
    carried: PendingUserMessage[]
  },
): Promise<void> {
  if (!args.onPromptLost) return
  // The send leaves the queue now, so putting it back later makes the only copy. One its sender took
  // back stays gone.
  const theirs = !args.direct && Boolean(args.queued) && !(await handOff.take())
  const turn = theirs ? { ...args, queued: undefined } : args

  args.onPromptLost({
    id: prompt.id,
    sentAt: prompt.sentAt,
    sentTo: prompt.sentTo,
    ...(prompt.askAgain && !theirs ? { askAgain: prompt.askAgain } : {}),
    putBack: async () =>
      (await requeueUnsent(turn, prompt.carried, [], false, undefined, true)) || theirs,
  })
}

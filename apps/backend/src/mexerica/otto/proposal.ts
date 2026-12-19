// What the person approves on the card before a post goes public (MEP-1289): the server checks
// it against the draft in Otto, every word of it, so the card always shows what will happen.
import { AppError } from '@/lib/errors'

import { exactDraft } from './posts'

import type { OttoDeps } from './client'
import type { OttoConnection } from './store'
import type { publishArgs } from './tool-args'
import type { z } from 'zod'

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The card showed exactly this post: the whole text of every part, the network, the account, the
 * LinkedIn page. Anything else is refused before Otto is asked to act. A post with images or an
 * article goes public from Otto itself: the card cannot show which image would go out.
 */
export async function checkProposal(
  row: OttoConnection,
  args: z.infer<typeof publishArgs>,
  deps: OttoDeps,
) {
  const draft = await exactDraft(row, args.postId, deps)

  if (!draft) {
    throw new AppError(409, 'otto_not_a_draft', 'Only a draft can be published or scheduled')
  }
  if (draft.kind === 'article' || draft.images > 0) {
    throw new AppError(
      409,
      'otto_open_in_otto',
      `Posts with images and articles are published or scheduled in Otto itself. Tell the person so in one simple sentence and give them this link to the draft: ${draft.ottoUrl}`,
    )
  }
  if (
    args.account !== row.name ||
    args.network !== draft.network ||
    !same(args.items, draft.items) ||
    (args.linkedinPage ?? null) !== draft.linkedinPage
  ) {
    throw new AppError(
      409,
      'otto_proposal_changed',
      'This is not the draft as it is in Otto. Read it again with otto_drafts and send the whole text, network and page exactly as returned.',
    )
  }
}

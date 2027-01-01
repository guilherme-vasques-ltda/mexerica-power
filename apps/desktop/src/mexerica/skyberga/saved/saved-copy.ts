// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What saved requests say when something is in the way, for the card and for the editor.
import { MAX_SAVED, MAX_SAVED_STEPS } from '../../../../shared/mexerica/skyberga-saved/types.ts'
import { sky } from '../copy.ts'

import type {
  NameProblem,
  SavedReply,
  StopReason,
  Unsavable,
} from '../../../../shared/mexerica/skyberga-saved/types.ts'
import type { SkyKey } from '../copy.ts'

const WHY: Record<Unsavable, SkyKey> = {
  nothing: 'There is nothing to save yet.',
  ends: 'It pays, deletes, or sends something without saying to whom. I cannot save that.',
  secret: 'It has a password or a code. That stays only with you.',
  other: 'Part of it is not a simple step that I can repeat.',
  busy: 'Wait until it ends, then save it.',
  long: 'It has more than {max} steps.',
}

export const whyNot = (why: Unsavable) => sky(WHY[why], { max: MAX_SAVED_STEPS })

const NAME: Record<NameProblem, SkyKey> = {
  command: '“{name}” is already a command',
  secret: 'This name looks like a password or a code',
  invalid: 'This name does not work',
}

export const nameWrong = (problem: NameProblem, name: string) => sky(NAME[problem], { name })

const STOPPED: Record<StopReason, SkyKey> = {
  missing: 'I did not find this on the screen.',
  yours: 'This part stays with you.',
  mode: 'Switch to Act mode to do this step.',
  person: 'I stopped because you were using the computer.',
  unsure: 'I do not know if this worked. Check it on the screen.',
  refused: 'You said no, so I did not do it.',
  failed: 'This step did not work.',
}

export const whyStopped = (reason: StopReason) => sky(STOPPED[reason])

/** What the editor or the list says when main refused. Null when it did what was asked. */
export function problemText(reply: SavedReply | null, name: string): string | null {
  if (!reply) return sky('I could not save that. Nothing changed.')
  if (reply.ok) return null
  const { problem, at } = reply

  switch (problem) {
    case 'command':
    case 'invalid':
      return nameWrong(problem, name)
    case 'secret':
      return at === undefined ? nameWrong(problem, name) : whyNot(problem)
    case 'taken':
      return sky('There is already a request “{name}”', { name })
    case 'unclear':
      return sky('I did not understand this step. Write it like “open Mail”.')
    case 'closed':
      return sky('Open the Skyberga bar first.')
    case 'off':
      return sky('Saved requests are off.')
    case 'vault':
      return sky('This Mac has no safe place to keep it, so I did not save it.')
    case 'full':
      return sky('You already have {max} saved requests. Delete one to save another.', {
        max: MAX_SAVED,
      })
    case 'nothing':
    case 'ends':
    case 'other':
    case 'busy':
    case 'long':
      return whyNot(problem)
  }
}

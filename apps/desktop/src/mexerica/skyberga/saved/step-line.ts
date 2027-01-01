// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { asksToApprove } from '../../../../shared/mexerica/skyberga-saved/approves.ts'
import { stepWords } from '../../../../shared/mexerica/skyberga-saved/step-words.ts'
import { skyLanguage } from '../copy.ts'

import type { SavedStep } from '../../../../shared/mexerica/skyberga-saved/types.ts'

export const wordsOf = (step: SavedStep) => stepWords(step, skyLanguage())

/** Whether the person is asked before this step, every time. */
export const asksFirst = (step: SavedStep) => step.action === 'send' || asksToApprove(step)

/** The name of the control a step is about. */
export const controlName = (step: SavedStep) =>
  'label' in step ? (step.label ?? '') : step.action === 'menu' ? step.menu : ''

/** The steps in one line, as the list and the questions show them. */
export const lineOf = (steps: readonly SavedStep[]) =>
  steps
    .map(wordsOf)
    .map((words, at) =>
      at && /^\p{Lu}\p{Ll}/u.test(words)
        ? words[0]!.toLocaleLowerCase(skyLanguage()) + words.slice(1)
        : words,
    )
    .join(', ')

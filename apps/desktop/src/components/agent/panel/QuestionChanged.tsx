import clsx from 'clsx'

import { questionChangedText } from './useQuestionChange'

/** Why what the person had picked or typed is gone; `announce()` already said it aloud. */
export function QuestionChanged({ className }: { className?: string }) {
  return (
    <p data-question-changed="" className={clsx('text-[12.5px] text-secondary', className)}>
      {questionChangedText()}
    </p>
  )
}

import { Check } from 'lucide-react'

import { t } from '../../i18n'

import { detailOf } from './model'
import { OptionPicture } from './OptionPicture'
import { OptionText } from './OptionText'

import type { OptionDetail } from './model'
import type { ReactNode } from 'react'

type Question = { question: string; options: string[]; optionDetails?: OptionDetail[] }

/** A closed question's options with what each was, to read: nothing here picks. */
export function ClosedOptions({ questions, chosen }: { questions: Question[]; chosen?: string }) {
  return questions
    .filter((question) => question.optionDetails)
    .map(({ question, options, optionDetails }) => (
      <div key={question} className="flex flex-col gap-1.5 pt-2">
        {questions.length > 1 && <span className="font-medium text-main">{question}</span>}
        <ul className="flex flex-col gap-1.5">
          {options.map((option) => {
            const detail = detailOf(optionDetails, option)
            const row = (thumbnail?: ReactNode) => (
              <div className="flex min-w-0 items-center gap-2 text-[13px] text-main">
                {thumbnail}
                {option === chosen && (
                  <Check role="img" aria-label={t('Selected')} className="size-3.5 shrink-0" />
                )}
                <OptionText option={option} detail={detail} />
              </div>
            )

            return (
              <li key={option}>
                {detail?.image ? (
                  <OptionPicture option={option} image={detail.image}>
                    {row}
                  </OptionPicture>
                ) : (
                  row()
                )}
              </li>
            )
          })}
        </ul>
      </div>
    ))
}

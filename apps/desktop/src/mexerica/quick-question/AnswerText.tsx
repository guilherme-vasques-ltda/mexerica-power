import { Fragment } from 'react'

import { t } from '../../i18n'

import { sourceId } from './sourceId.ts'

import type { QuickQuestionAnswer } from '../../../shared/mexerica/quick-question.ts'

/**
 * The AI's answer as untrusted data: plain text in paragraphs. Only the `[n]` of a listed source
 * does anything; no Markdown, HTML, image or link from it is ever read.
 */
export function AnswerText({ answer, listId }: { answer: QuickQuestionAnswer; listId: string }) {
  const listed = new Set(answer.sources.map(({ id }) => id))
  const goTo = (id: number) => {
    const row = document.getElementById(sourceId(listId, id))

    row?.scrollIntoView({ block: 'nearest' })
    row?.querySelector('a')?.focus({ preventScroll: true })
  }

  return answer.text.split(/\n{2,}/).map((paragraph, index) => (
    <p key={index} dir="auto" className="whitespace-pre-wrap text-main">
      {paragraph.split(/(\[\d{1,3}\])/).map((piece, at) => {
        const id = at % 2 ? Number(piece.slice(1, -1)) : 0

        if (!listed.has(id)) return <Fragment key={at}>{piece}</Fragment>

        return (
          <button
            key={at}
            type="button"
            aria-label={t('Source {n}', { n: id })}
            onClick={() => goTo(id)}
            className="cursor-pointer rounded text-link outline-none hover:underline focus-visible:ring-1 focus-visible:ring-line-focus"
          >
            {piece}
          </button>
        )
      })}
    </p>
  ))
}

import { questionChangedText } from '../../components/agent/panel/useQuestionChange'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { UnsentPlace } from '../../views/inbox/unsentAnswers'

/** The question a field answers, as its card asks it at that moment. */
export type Asked = {
  question: string
  /** It is the only one on the card. */
  alone: boolean
  /** How many times the Bot had changed the card. */
  times: number
  /** The request it belongs to. */
  scope?: string
}

/** Whether words dictated for `then` answer `now`: the same question, or the card's only one reworded. */
export function sameAsked(then: Asked | undefined, now: Asked | undefined) {
  if (!then || !now) return true

  return then.scope === now.scope && (then.question === now.question || (then.alone && now.alone))
}

/** Words whose question is gone enter no other one: they wait in a notice, to be copied. */
export function offerSpoken(text: string) {
  toast.info(questionChangedText(), text, {
    action: { label: t('Copy'), onClick: () => void copySpoken(text) },
    timeoutMs: 0,
    dedupe: false,
  })
}

const offered = new Set<string>()

export function offerRemovedWords(place: UnsentPlace | undefined, words: readonly string[]) {
  if (!place) return
  words.forEach((text, index) => {
    if (!text) return
    const key = JSON.stringify([place.scope, place.of, index])

    if (offered.has(key)) return
    offered.add(key)
    if (offered.size > 64) offered.delete(offered.keys().next().value!)
    offerSpoken(text)
  })
}

async function copySpoken(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(t('Copied'))
  } catch {
    toast.error(t('Could not copy'))
    offerSpoken(text)
  }
}

/** The card has no place left for a recording under way. */
export function tellDictationStopped() {
  toast.info(t('Dictation stopped'), questionChangedText(), { timeoutMs: 0 })
}

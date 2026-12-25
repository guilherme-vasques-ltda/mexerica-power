// Only a single private status question with an explicit delay. Mixed requests stay in chat.
import { autoQuestionRefusal } from '../berga/autopilot-auto-question'

import { DEFAULT_DEADLINE_MS, MIN_INTERVAL_MS } from './policy'

import type { LoopRequest } from './policy'

const pt =
  /^(?:confira|verifique|veja|cheque) (?:daqui a|em) (\d{1,5}) (min|minutos?|horas?) se (.+?)(?: e (?:me )?(?:conte o resultado|avis[ae]|diga o resultado))?$/iu
const en =
  /^check in (\d{1,5}) (min|minutes?|hours?) (?:whether|if) (.+?)(?: and (?:let me know|tell me the result))?$/iu

export function timedCheck(text: string): LoopRequest | undefined {
  const match = pt.exec(text) ?? en.exec(text)
  const condition = match?.[3]?.trim()

  if (!match || !condition || !/^[\p{L}\p{M}\d #_-]{1,160}$/u.test(condition)) return
  if (
    /\b(?:e|ou|and|or|then|depois|quando|when)\b/iu.test(condition) ||
    autoQuestionRefusal(condition)
  )
    return
  const inMinutes = Number(match[1]) * (/^h/iu.test(match[2]!) ? 60 : 1)

  if (inMinutes * 60_000 < MIN_INTERVAL_MS || inMinutes * 60_000 > DEFAULT_DEADLINE_MS) return

  // The person asked for the result at one specific time, even if the work is still pending.
  return { reason: condition, check: condition + '?', inMinutes, maxChecks: 1 }
}

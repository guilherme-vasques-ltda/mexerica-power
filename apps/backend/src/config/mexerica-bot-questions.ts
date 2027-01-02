import { bool, boundedInt } from './env'

export function mexericaBotQuestionsConfig() {
  return {
    enabled: bool('MEXERICA_BOT_QUESTION_LIMITS', true),
    perDay: boundedInt('MEXERICA_BOT_QUESTIONS_PER_DAY', 200, { min: 1, max: 10_000 }),
  }
}

import { t } from '../../i18n/index.ts'

/** What a refused question or research says, by the server's code only. */
export function quickQuestionProblem(code: string | undefined): string {
  const said: Record<string, string> = {
    quick_question_unavailable: t('Your AI did not answer. Try again.'),
    quick_question_unsupported: t("This AI can't answer quick questions yet. Choose another one."),
    quick_question_busy: t('Too many questions in a row. Wait a minute and try again.'),
    research_off: t('No research service is in use.'),
    research_key_missing: t('Save a working key for this service first.'),
    research_key_invalid: t('The service did not accept this key.'),
    research_no_credit: t('Your research service account has no credit left.'),
    research_limited: t('The research service is limiting requests. Try again later.'),
    research_daily_limit: t("You reached today's web research limit."),
    research_turn_limit: t('This question reached its web research limit.'),
    research_refused: t('The research service refused this request.'),
    research_unavailable: t('Could not reach the service. Try again.'),
    research_secret: t('The question seems to hold a password or key. Remove it and try again.'),
    research_continuation_unavailable: t('This part is no longer available.'),
  }

  return said[code ?? ''] ?? t('Something went wrong')
}

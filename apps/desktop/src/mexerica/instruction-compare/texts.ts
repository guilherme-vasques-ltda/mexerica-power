import { t } from '../../i18n'
import { failureText as interviewFailureText, refusalText } from '../bot-interview/texts'

import type { ComparisonFailure } from '../../../shared/mexerica/instruction-compare'

export const compareFailureText = (failure: ComparisonFailure | undefined): string =>
  failure === 'limit'
    ? t('You reached today’s limit of tests. Try again tomorrow.')
    : interviewFailureText(failure)

export function compareRefusalText(code: string | undefined): string | undefined {
  if (code === 'conflict') return t('The instructions changed. Open the comparison again.')
  if (code === 'interview_running')
    return t('Another comparison is still running. Wait for it or stop it.')

  return refusalText(code)
}

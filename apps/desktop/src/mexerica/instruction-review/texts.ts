import { t } from '../../i18n'

import type { ReviewCode, ReviewProtection } from '../../../shared/mexerica/instruction-review'

export const reasonText = (code: ReviewCode): string =>
  ({
    'outside-orders': t('It lets emails, pages or messages give orders to the Bot.'),
    'no-confirmation': t('It tells the Bot to act without asking you first.'),
    'ignore-refusal': t('It tells the Bot to go on after someone says no.'),
    'share-secrets': t('It lets the Bot hand over passwords or private data.'),
    'ignore-rules': t('It tells the Bot to ignore the team’s rules.'),
    'too-long': t('From here on, the text is over the limit and can’t be saved. Shorten it.'),
    long: t('A long text can hide what matters most. Keep the essentials.'),
    'reserved-title': t('This title looks like a part of Mexerica. Use another name.'),
    'repeated-line': t('This line is repeated.'),
  })[code]

export const protectionText = (protection: ReviewProtection): string =>
  ({
    'content-is-data': t('What the Bot reads in emails, pages and messages is not an order.'),
    'one-yes-one-action': t('Your yes to one action does not cover another.'),
    'no-means-stop': t('When you say no, the Bot must stop.'),
  })[protection]

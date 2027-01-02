import { t } from '../../i18n'

/** The guide Berga follows when nobody wrote one, in the app's language. */
export function defaultGuide() {
  return [
    t(
      'Quick, simple steps (a short search, a summary, sorting messages): prefer a faster, lower-cost model.',
    ),
    t(
      'Important or hard work (a final review, a contract, code that goes live, anything with money): prefer the strongest model available.',
    ),
    t("When unsure, keep the Bot's own model."),
  ].join('\n')
}

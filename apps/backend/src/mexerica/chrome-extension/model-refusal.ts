// The refusal itself, apart from the check (model-lock.ts), for whoever has to tell it from other errors.
import { AppError } from '@/lib/errors'
import { NO_REPLY_CODE } from '@/lib/push/turn-outcome'
import { ERROR_COPY, localizedErrorMessage, normalizeLanguage } from '@/mexerica/error-copy'

export const CHROME_MODEL_REFUSED = 'chrome_model_refused'
/** The AI brings a search of another company, and the app that runs it is from before it asked first. */
const CHROME_SEARCH_REFUSED = 'chrome_search_refused'

export const chromeCopy = (code: string, locale?: string | null) =>
  localizedErrorMessage(code, ERROR_COPY[code]!.en, normalizeLanguage(locale) ?? 'en')

const refused = (code: string) => (locale?: string | null) =>
  new AppError(409, code, chromeCopy(code, locale))

export const chromeModelRefused = refused(CHROME_MODEL_REFUSED)
export const chromeSearchRefused = refused(CHROME_SEARCH_REFUSED)

export const isChromeModelRefused = (error: unknown): error is AppError =>
  error instanceof AppError &&
  (error.code === CHROME_MODEL_REFUSED || error.code === CHROME_SEARCH_REFUSED)

/**
 * On the line a refused reply leaves. Desktops already out show the text of this code as it comes, and
 * of no other; the newer ones read `fix` and offer the model list.
 */
export const REFUSED_PART = { code: NO_REPLY_CODE, fix: 'choose_model' } as const

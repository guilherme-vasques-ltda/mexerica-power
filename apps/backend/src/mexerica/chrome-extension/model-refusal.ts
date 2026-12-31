// The refusal itself, apart from the check (model-lock.ts), for whoever has to tell it from other errors.
import { AppError } from '@/lib/errors'
import { NO_REPLY_CODE } from '@/lib/push/turn-outcome'
import { ERROR_COPY, localizedErrorMessage, normalizeLanguage } from '@/mexerica/error-copy'

export const CHROME_MODEL_REFUSED = 'chrome_model_refused'

export const chromeModelRefused = (locale?: string | null) =>
  new AppError(
    409,
    CHROME_MODEL_REFUSED,
    localizedErrorMessage(
      CHROME_MODEL_REFUSED,
      ERROR_COPY[CHROME_MODEL_REFUSED]!.en,
      normalizeLanguage(locale) ?? 'en',
    ),
  )

export const isChromeModelRefused = (error: unknown): error is AppError =>
  error instanceof AppError && error.code === CHROME_MODEL_REFUSED

/**
 * On the line a refused reply leaves. Desktops already out show the text of this code as it comes, and
 * of no other; the newer ones read `fix` and offer the model list.
 */
export const REFUSED_PART = { code: NO_REPLY_CODE, fix: 'choose_model' } as const

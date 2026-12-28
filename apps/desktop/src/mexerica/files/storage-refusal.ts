// What the server refuses about a file it keeps, by code, in the app's language: the link a file goes
// to knows no account or language, so the server's own words come in English.
import { t } from '../../i18n/index.ts'

/** The link ran out, was used or got only part of the file: every new try starts with a new one. */
const again = () => t('Something went wrong. Try again.')

const REFUSALS: Record<string, () => string> = {
  mexerica_storage_disabled: () => t('Not available on this server'),
  storage_busy: () => t('The server is busy. Try again in a moment.'),
  storage_file_too_large: () => t('File is too large'),
  storage_invalid_name: () => t('This name has a character that cannot be used.'),
  storage_provider_unavailable: again,
  storage_quota_exceeded: () => t('No space left. Free up space and try again.'),
  storage_read_only: () => t('You do not have permission to change everything in here.'),
  storage_size_mismatch: again,
  storage_ticket_invalid: again,
  // The computer that keeps the files is off, or did not answer.
  storage_unavailable: () => t('The computer is offline. Open it and try again.'),
  storage_upload_used: again,
}

/** The sentence for a refusal about a kept file; any other code has none. */
export function storageRefusal(code: string | undefined): string | undefined {
  return code && Object.hasOwn(REFUSALS, code) ? REFUSALS[code]!() : undefined
}

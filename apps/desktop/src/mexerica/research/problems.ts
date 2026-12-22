import { t } from '../../i18n/index.ts'

/** What a refused research change says, by the server's code only. */
export function researchProblem(code: string | undefined): string {
  const said: Record<string, string> = {
    research_key_invalid: t('The service did not accept this key.'),
    research_key_malformed: t('This does not look like an API key.'),
    research_key_missing: t('Save a working key for this service first.'),
    research_key_checks_limited: t('Too many key checks. Try again later.'),
    research_unreachable: t('Could not reach the service. Try again.'),
    voice_insecure_server: t('Web research needs a server with HTTPS, to keep your key private.'),
  }

  return said[code ?? ''] ?? t('Something went wrong')
}

// The server's side of the shared redaction (packages/redaction): the server's own secret scanner
// first, then the rules the Desktop runs too, so an error report is cleaned the same way wherever
// it leaves from.
import { redactSecretsSync } from '@/lib/secrets/scan'

import { redactText } from '../../../../../packages/redaction/src/redact.ts'

export { redactDeep, redactText } from '../../../../../packages/redaction/src/redact.ts'

/** Secrets, personal folder names, sign-ins in links, sensitive parameters and headers hidden. */
export function redactReportText(text: string): string {
  return redactText(redactSecretsSync(text))
}

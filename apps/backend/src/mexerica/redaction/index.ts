// The server's side of the shared redaction (packages/redaction): the server's own secret scanner
// first, then the rules the Desktop runs too, so an error report is cleaned the same way wherever
// it leaves from.
import { redactSecretsSync } from '@/lib/secrets/scan'

import { REDACTED, redactText } from '../../../../../packages/redaction/src/redact.ts'

export {
  CREDENTIAL_HIDDEN,
  carriesCredential,
} from '../../../../../packages/redaction/src/credential-cues.ts'
export { redactDeep, redactText } from '../../../../../packages/redaction/src/redact.ts'

// The scanner leaves its own placeholder alone; ours rides as one through it, so cleaning a
// text that was already cleaned changes nothing.
const KEPT = '[REDACTED:kept]'

/** Secrets, personal folder names, sign-ins in links, sensitive parameters and headers hidden. */
export function redactReportText(text: string): string {
  return redactText(redactSecretsSync(text.replaceAll(REDACTED, KEPT)).replaceAll(KEPT, REDACTED))
}

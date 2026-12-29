// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Redaction for anything that leaves the app as telemetry. Error text often
// echoes backend payloads, and this tool handles tokens, kubeconfigs, and pod
// logs — strip likely-sensitive substrings and cap the length before reporting.
// Telemetry needs the failure shape, not the full payload.
//
// Lives apart from `analytics.ts` so it can be tested without pulling in
// posthog-js and `import.meta.env`. Under-redacting is a privacy bug, so the
// patterns are exercised directly in reportRedaction.test.ts.

import { sourceText } from '../i18n/index.ts'

import { privateText } from '../mexerica/redaction/privateText.ts'

export { MAX_REPORT_TEXT_LENGTH } from '../mexerica/redaction/privateText.ts'

export function sanitizeReportText(value: unknown): string | undefined {
  return typeof value === 'string' ? privateText(sourceText(value)) : undefined
}

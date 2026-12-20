// What a report hides before the person even sees its card: secrets the server's own scanner finds,
// and the obvious personal data (e-mail addresses, phone numbers, network addresses, Brazilian
// tax ids, card numbers and credentials inside links), then the rules every error report shares
// (personal folder names, headers, sensitive link parameters). It errs on the side of hiding.
import { redactReportText } from '@/mexerica/redaction'

const RULES: { pattern: RegExp; label: string }[] = [
  {
    pattern: /\b[a-z][a-z0-9+.-]{0,20}:\/\/[^\s/@:]{1,200}:[^\s/@]{1,200}@/giu,
    label: '[link with sign-in]',
  },
  { pattern: /[\w.+-]{1,64}@[\w.-]{1,253}\.[a-z]{2,24}\b/giu, label: '[e-mail]' },
  { pattern: /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/gu, label: '[CPF]' },
  { pattern: /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/gu, label: '[CNPJ]' },
  { pattern: /\b(?:\d[ -]?){13,19}\b/gu, label: '[card number]' },
  { pattern: /\b(?:\d{1,3}\.){3}\d{1,3}\b/gu, label: '[IP address]' },
  { pattern: /\b(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}\b/giu, label: '[IP address]' },
  { pattern: /(?:\+\d{1,3}[\s.-]?)?\(?\d{2,3}\)?[\s.-]?\d{4,5}[\s.-]?\d{4}\b/gu, label: '[phone]' },
  {
    pattern:
      /([?&](?:token|key|api_key|apikey|secret|password|pass|sig|signature|code|auth)=)[^\s&#]+/giu,
    label: '$1[hidden]',
  },
]

/** The text with secrets and obvious personal data replaced by labels. */
export function maskReportText(text: string): string {
  let masked = redactReportText(text)

  for (const { pattern, label } of RULES) masked = masked.replace(pattern, label)

  return masked
}

/** A stored report's texts under today's rules: one proposed before them leaves clean too. */
export function maskReport<T extends { title: string; description: string; steps?: string }>(
  report: T,
): T {
  return {
    ...report,
    title: maskReportText(report.title),
    description: maskReportText(report.description),
    ...(report.steps ? { steps: maskReportText(report.steps) } : {}),
  }
}

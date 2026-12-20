import { t } from '../../i18n'
import { detectPastedSecrets } from '../paste-secret/detectPastedSecrets.ts'
import { detectSecret } from '../paste-secret/detectSecret.ts'

const REDACTED = '[redacted]'

export function redactCapturedText(text: string): string {
  let out = text.slice(0, 20000)
  const batch = detectPastedSecrets(out)

  if (batch) {
    for (const secret of batch.secrets) {
      if (secret.value) out = out.split(secret.value).join(REDACTED)
    }
  }
  for (let i = 0; i < 200; i += 1) {
    const found = detectSecret(out)

    if (!found || found.value === REDACTED) break
    out = out.split(found.value).join(REDACTED)
  }

  return out
}

export function windowTextChipLabel(count: number): string {
  return count === 1 ? t('Window text · 1 item') : t('Window text · {n} items', { n: count })
}

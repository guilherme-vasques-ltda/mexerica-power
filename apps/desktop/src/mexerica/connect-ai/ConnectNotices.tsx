import { ExternalLink } from 'lucide-react'

import { t } from '../../i18n'

import { VERCEL_TOKEN_PASS_DOCS_URL } from './vercelTokenPass'

/** On the Vercel card: one key serves the pass and the full catalog; billing follows the key. */
export function VercelTokenPassNotice() {
  return (
    <div role="note" className="space-y-1.5 rounded-lg bg-state-hover px-3 py-2">
      <p className="text-[12px] text-secondary">
        {t(
          'The same key works for the Vercel Token Pass and the full catalog. The short list only filters which models show; billing still follows the key. To avoid extra charges, create the key with “Restrict to Token Pass only”.',
        )}
      </p>
      <a
        href={VERCEL_TOKEN_PASS_DOCS_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="flex w-fit items-center gap-1.5 text-xs text-secondary hover:text-main hover:underline"
      >
        <ExternalLink className="h-3.5 w-3.5" />
        {t('How the Token Pass works')}
      </a>
    </div>
  )
}

/** Why this computer cannot connect an AI with a key, while it cannot. */
export function KeysOff({ enabled, checking }: { enabled: boolean; checking: boolean }) {
  if (enabled) return null

  return (
    <p role="status" className="text-xs text-secondary">
      {checking
        ? t('Checking connection…')
        : t(
            'This computer can’t connect an AI with a key right now. Ask your server administrator to check that it is turned on for your system.',
          )}
    </p>
  )
}

/** This computer's connections could not be read, and why when it is known. */
export function Unavailable({ failed, linux }: { failed: boolean; linux: boolean }) {
  if (!failed) return null

  return (
    <p role="status" className="text-xs text-secondary">
      {linux
        ? t(
            'On Linux, connecting an AI with a key needs glibc 2.36 or later. Systems using musl are not supported.',
          )
        : t('Unavailable right now')}
    </p>
  )
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Check } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { requestAddAccount } from '../../app/accounts'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'

import { LegalDocumentDialog } from './LegalDocumentDialog'

import type { LegalConsentStatus, LegalDocId } from '../../../shared/mexerica/legal-consent'

const BERGA_FIGURINHA = '/mexerica/figurinhas/berga/combinado.png'

function LegalDocRow({
  id,
  title,
  version,
  accepted,
  checked,
  busy,
  label,
  onToggle,
  onRead,
}: {
  id: LegalDocId
  title: string
  version: string
  accepted: boolean
  checked: boolean
  busy: boolean
  label: string
  onToggle: (next: boolean) => void
  onRead: () => void
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-3.5">
      <Checkbox
        id={`legal-consent-${id}`}
        checked={checked}
        disabled={busy}
        onCheckedChange={(next) => onToggle(next)}
        aria-label={label}
        className="!size-6 cursor-pointer data-[unchecked]:border-line-focus"
      />
      <label htmlFor={`legal-consent-${id}`} className="min-w-0 flex-1 cursor-pointer select-none">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13.5px] font-semibold text-primary">{title}</span>
          {accepted ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-status-success/15 px-2 py-0.5 text-[11px] font-medium text-status-success">
              <Check className="size-3" aria-hidden="true" />
              {t('Accepted')}
            </span>
          ) : (
            <span className="rounded-full bg-status-attention/15 px-2 py-0.5 text-xs font-medium text-primary">
              {t('Pending')}
            </span>
          )}
        </div>
        <p className="mt-0.5 text-[12px] text-tertiary">
          {t('Version {version}', { version })} · {label}
        </p>
      </label>
      <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={onRead}>
        {t('Read in app')}
      </Button>
    </div>
  )
}

export function LegalConsentStep({
  status,
  onAccepted,
  onLogout,
}: {
  status: LegalConsentStatus
  onAccepted: (next: LegalConsentStatus) => void
  onLogout?: () => void
}) {
  const [termsChecked, setTermsChecked] = useState(status.terms.accepted)
  const [privacyChecked, setPrivacyChecked] = useState(status.privacy.accepted)
  const [readingDoc, setReadingDoc] = useState<LegalDocId | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const canContinue = termsChecked && privacyChecked && !busy

  const submit = async () => {
    if (!canContinue) return
    setBusy(true)
    setError(null)
    try {
      const next = await api.mexericaLegalConsentSave({
        terms: { version: status.terms.requiredVersion, accepted: true },
        privacy: { version: status.privacy.requiredVersion, accepted: true },
      })

      if (next.allAccepted) onAccepted(next)
      else setError(t('Please accept both documents to continue.'))
    } catch {
      setError(t('Could not save'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="mx-auto flex w-full max-w-[540px] flex-col gap-4 text-[13px] leading-5 text-secondary">
        <div className="flex items-center gap-3.5">
          <img src={BERGA_FIGURINHA} alt="Berga" className="size-16 shrink-0 object-contain" />
          <div>
            <h1 className="text-[20px] font-semibold leading-tight text-primary">
              {t('Before you start, review and accept')}
            </h1>
            <p className="mt-1 text-[13px] text-secondary">
              {t(
                'Review and accept both documents below to use your Mexerica account. You can read each one right here.',
              )}
            </p>
          </div>
        </div>

        <div className="divide-y divide-line-control overflow-hidden rounded-xl border border-line-control bg-surface-raised">
          <LegalDocRow
            id="terms"
            title={t('Terms of Service')}
            version={status.terms.requiredVersion}
            accepted={status.terms.accepted}
            checked={termsChecked}
            busy={busy}
            label={t('I read and accept the Terms of Service')}
            onToggle={setTermsChecked}
            onRead={() => setReadingDoc('terms')}
          />
          <LegalDocRow
            id="privacy"
            title={t('Privacy Policy')}
            version={status.privacy.requiredVersion}
            accepted={status.privacy.accepted}
            checked={privacyChecked}
            busy={busy}
            label={t('I read and accept the Privacy Policy')}
            onToggle={setPrivacyChecked}
            onRead={() => setReadingDoc('privacy')}
          />
        </div>

        {error && (
          <p role="alert" className="text-[12.5px] text-status-attention">
            {error}
          </p>
        )}

        <div className="flex flex-col items-center gap-1.5 pt-2">
          <Button
            type="button"
            className="w-full"
            disabled={!canContinue}
            onClick={() => void submit()}
          >
            {busy ? t('Saving…') : t('Accept and continue')}
          </Button>
          {(!termsChecked || !privacyChecked) && (
            <p className="text-[12px] text-tertiary">
              {t('Check both Terms of Service and Privacy Policy to continue.')}
            </p>
          )}
          <Menu>
            <MenuTrigger
              disabled={busy}
              className="min-h-9 px-2 text-[13px] font-medium text-tertiary hover:text-secondary"
            >
              {t('Not now — manage my account')}
            </MenuTrigger>
            <MenuContent align="center" className="min-w-52">
              <MenuItem onClick={() => requestAddAccount({ switching: true })}>
                {t('Switch account')}
              </MenuItem>
              {onLogout && <MenuItem onClick={onLogout}>{t('Log out')}</MenuItem>}
            </MenuContent>
          </Menu>
        </div>
      </div>

      <LegalDocumentDialog doc={readingDoc} onClose={() => setReadingDoc(null)} />
    </>
  )
}

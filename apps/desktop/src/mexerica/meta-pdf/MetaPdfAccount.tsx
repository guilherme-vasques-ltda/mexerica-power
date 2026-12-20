import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { Field } from '../connect-ai/ConnectAiParts'
import { ModalBody, ModalEmpty, ModalFooter } from '../dialog/ModalLayout'

import { dayText, metaPdfIssueText } from './copy'

import type { MetaPdfConnectionView } from '../../../shared/mexerica/meta-pdf'
import type { MetaPdfAvailability, MetaPdfShownIssue } from './api'

type Busy = 'connect' | 'test' | 'revoke' | undefined

function Status({ busy, issue }: { busy: Busy; issue?: MetaPdfShownIssue }) {
  if (busy)
    return (
      <span role="status" className="flex items-center gap-2">
        <LoaderCircle aria-hidden className="size-3.5 motion-safe:animate-spin" />
        {busy === 'test' ? t('Testing…') : t('Saving…')}
      </span>
    )
  if (issue)
    return (
      <span role="alert" className="text-status-danger">
        {metaPdfIssueText(issue)}
      </span>
    )

  return null
}

function KeyForm({
  busy,
  issue,
  onCancel,
  onConnect,
}: {
  busy: Busy
  issue?: MetaPdfShownIssue
  onCancel: () => void
  onConnect: (key: string, payerLabel: string) => void
}) {
  const [key, setKey] = useState('')
  const [payer, setPayer] = useState('')
  const ready = key.trim().length >= 16 && payer.trim().length > 0 && !busy

  return (
    <>
      <ModalBody className="space-y-4">
        <p className="text-[13px] leading-5 text-main">
          {t(
            'Connect a Meta key only for documents. It stays in the vault on this computer, for you in this team, and you can remove it at any time.',
          )}
        </p>
        <p className="text-[12.5px] leading-5 text-secondary">
          {t(
            'The image and voice keys are not used here, and no conversation is opened with Meta.',
          )}
        </p>
        <Field label={t('Meta API key')}>
          <input
            className={fieldClass}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={key}
            disabled={Boolean(busy)}
            onChange={(event) => setKey(event.target.value)}
          />
        </Field>
        <Field label={t('Who pays')} hint={t('Shown in the review before every send.')}>
          <input
            className={fieldClass}
            value={payer}
            maxLength={80}
            disabled={Boolean(busy)}
            placeholder={t('For example: Ana’s Meta account')}
            onChange={(event) => setPayer(event.target.value)}
          />
        </Field>
      </ModalBody>
      <ModalFooter status={<Status busy={busy} issue={issue} />}>
        <Button variant="ghost" size="sm" disabled={Boolean(busy)} onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button size="sm" disabled={!ready} onClick={() => onConnect(key.trim(), payer.trim())}>
          {t('Save key')}
        </Button>
      </ModalFooter>
    </>
  )
}

/** The documents key for this person and team: saved or not, tested or not, and removal. */
export function MetaPdfAccount({
  connection,
  access,
  busy,
  issue,
  onCancel,
  onConnect,
  onTest,
  onRevoke,
  onContinue,
}: {
  connection: MetaPdfConnectionView
  access: MetaPdfAvailability | null
  busy: Busy
  issue?: MetaPdfShownIssue
  onCancel: () => void
  onConnect: (key: string, payerLabel: string) => void
  onTest: () => void
  onRevoke: () => void
  onContinue: () => void
}) {
  const [removing, setRemoving] = useState(false)

  if (connection.status === 'unavailable')
    return (
      <>
        <ModalBody>
          <ModalEmpty title={t('Not available on this computer')}>
            {t(
              'Reading PDFs with Meta needs the secure vault on this computer and an up-to-date app.',
            )}
          </ModalEmpty>
        </ModalBody>
        <ModalFooter status={<Status busy={busy} issue={issue} />}>
          <Button size="sm" onClick={onCancel}>
            {t('Close')}
          </Button>
        </ModalFooter>
      </>
    )
  if (connection.status !== 'configured')
    return <KeyForm busy={busy} issue={issue} onCancel={onCancel} onConnect={onConnect} />

  if (removing)
    return (
      <>
        <ModalBody className="space-y-2">
          <h3 className="text-[14px] font-medium text-main">{t('Remove the documents key?')}</h3>
          <p className="text-[13px] leading-5 text-secondary">
            {t(
              'The key leaves the vault on this computer. Nothing more goes to Meta until you save another one.',
            )}
          </p>
        </ModalBody>
        <ModalFooter status={<Status busy={busy} issue={issue} />}>
          <Button
            variant="ghost"
            size="sm"
            disabled={Boolean(busy)}
            onClick={() => setRemoving(false)}
          >
            {t('Cancel')}
          </Button>
          <Button variant="destructive" size="sm" disabled={Boolean(busy)} onClick={onRevoke}>
            {t('Remove key')}
          </Button>
        </ModalFooter>
      </>
    )

  return (
    <>
      <ModalBody className="space-y-3">
        <dl className="divide-y divide-line-control/60">
          <div className="flex items-baseline justify-between gap-4 py-1.5">
            <dt className="text-[12.5px] text-secondary">{t('Documents key')}</dt>
            <dd className="text-right text-[13px] text-main">{t('Saved on this computer')}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-4 py-1.5">
            <dt className="text-[12.5px] text-secondary">{t('Who pays')}</dt>
            <dd className="text-right text-[13px] text-main">{connection.payerLabel}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-4 py-1.5">
            <dt className="text-[12.5px] text-secondary">{t('Access and cost')}</dt>
            <dd className="text-right text-[13px] text-main">
              {access
                ? t('Proven until {day}', { day: dayText(access.expiresAt) })
                : t('Not proven yet')}
            </dd>
          </div>
        </dl>
        {!access && (
          <div className="space-y-1 rounded-lg bg-surface-sunken p-3">
            <p className="text-[12.5px] leading-5 text-main">
              {t(
                'Saving the key does not prove it works. To read your PDFs, first run a test with a made-up PDF.',
              )}
            </p>
            <p className="text-[12px] leading-5 text-tertiary">
              {t(
                'The test is optional and sends nothing of yours. Before it runs, you see who pays and the most it may cost, and you approve it.',
              )}
            </p>
          </div>
        )}
      </ModalBody>
      <ModalFooter status={<Status busy={busy} issue={issue} />}>
        <Button
          variant="ghost"
          size="sm"
          disabled={Boolean(busy)}
          onClick={() => setRemoving(true)}
        >
          {t('Remove key')}
        </Button>
        {access ? (
          <Button size="sm" disabled={Boolean(busy)} onClick={onContinue}>
            {t('Continue')}
          </Button>
        ) : (
          <Button size="sm" disabled={Boolean(busy)} onClick={onTest}>
            {t('Test connection')}
          </Button>
        )}
      </ModalFooter>
    </>
  )
}

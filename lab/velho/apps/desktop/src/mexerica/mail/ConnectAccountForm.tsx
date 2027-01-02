// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { mailClient } from './client'
import { mailError } from './errors'
import { GmailFields } from './GmailFields'
import { isAddress, isHost, MAIL_PRESETS } from './model'
import { mailKeys, useMailState } from './queries'
import { SignIn } from './SignIn'

import type { MailScope } from './client'
import type { MailAccount, MailEndpoint } from '../../../shared/mexerica/mail-contract'
import type { FormEvent, ReactNode } from 'react'

const OTHER = 'other'
const GMAIL = 'gmail'
/** Signing in on the provider's page, apart from Gmail through Connectors. */
const SIGN_IN = [
  { value: 'google', label: 'Gmail', provider: 'gmail' },
  { value: 'microsoft', label: 'Outlook, Microsoft 365', provider: 'outlook' },
] as const

const imapEndpoint = (host: string, port: string): MailEndpoint =>
  port === '143' ? { host, port: 143, security: 'starttls' } : { host, port: 993, security: 'tls' }
const smtpEndpoint = (host: string, port: string): MailEndpoint =>
  port === '587' ? { host, port: 587, security: 'starttls' } : { host, port: 465, security: 'tls' }

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-[12px] font-medium text-secondary">{label}</span>
      {children}
    </label>
  )
}

export const inputClass = `${fieldClass} h-9 text-[13px]`

type Server = { host: string; port: string }

function ServerFields({
  title,
  value,
  ports,
  placeholder,
  onChange,
}: {
  title: string
  value: Server
  ports: { value: string; label: string }[]
  placeholder: string
  onChange: (next: Server) => void
}) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-48 flex-1">
        <Field label={title}>
          <input
            className={inputClass}
            value={value.host}
            placeholder={placeholder}
            autoCapitalize="off"
            spellCheck={false}
            onChange={(event) => onChange({ ...value, host: event.target.value })}
          />
        </Field>
      </div>
      <AppSelect
        ariaLabel={t('Port of {server}', { server: title })}
        value={value.port}
        options={ports}
        onValueChange={(port) => onChange({ ...value, port })}
      />
    </div>
  )
}

/** The first thing the form still lacks, or null when it can be sent. */
function formProblem(email: string, password: string, hosts: string[]): string | null {
  if (!isAddress(email)) return t('Enter a valid email address')
  if (!password) return t('Enter the app password')
  if (!hosts.every(isHost)) return t('Enter both server names, such as imap.example.com')

  return null
}

/** The password is only ever in this field and in the one request that carries it. */
export function ConnectAccountForm({
  scope,
  onConnected,
  onCancel,
}: {
  scope: MailScope
  onConnected: (account: MailAccount) => void
  onCancel?: () => void
}) {
  const mail = useMailState(scope).data?.mail
  const gmailOffered = mail?.providers.includes(GMAIL) ?? false
  const signIns = SIGN_IN.filter(({ provider }) => mail?.signIn?.includes(provider))
  const googleOffered = signIns.some(({ provider }) => provider === GMAIL)
  const [preset, setPreset] = useState(
    googleOffered || !gmailOffered ? (signIns[0]?.value ?? MAIL_PRESETS[0].id) : GMAIL,
  )
  const [address, setAddress] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('')
  const [username, setUsername] = useState('')
  const [imap, setImap] = useState<Server>({ host: '', port: '993' })
  const [smtp, setSmtp] = useState<Server>({ host: '', port: '465' })
  const [busy, setBusy] = useState(false)
  const gmail = preset === GMAIL
  const signIn = signIns.find(({ value }) => value === preset)
  const chosen = MAIL_PRESETS.find((item) => item.id === preset)

  const connect = async (request: () => Promise<MailAccount>) => {
    setBusy(true)
    try {
      const account = await request()

      queryClient.setQueryData<MailAccount[]>(mailKeys.accounts(scope), (current) => [
        ...(current ?? []).filter((item) => item.id !== account.id),
        account,
      ])
      onConnected(account)
    } catch (error) {
      mailError(t("Couldn't connect the account"), error)
    } finally {
      setPassword('')
      setBusy(false)
    }
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || signIn) return
    const email = address.trim()

    if (gmail) {
      if (email)
        await connect(() =>
          mailClient(scope).connectGmail({ address: email, displayName: displayName.trim() }),
        )

      return
    }
    const servers = chosen ?? {
      imap: imapEndpoint(imap.host.trim().toLowerCase(), imap.port),
      smtp: smtpEndpoint(smtp.host.trim().toLowerCase(), smtp.port),
    }

    const problem = formProblem(email, password, [servers.imap.host, servers.smtp.host])

    if (problem) {
      toast.error(problem)

      return
    }
    await connect(() =>
      mailClient(scope).connect({
        address: email,
        displayName: displayName.trim(),
        ...(!chosen && username.trim() ? { username: username.trim() } : {}),
        password,
        imap: servers.imap,
        smtp: servers.smtp,
      }),
    )
  }

  return (
    <form className="flex max-w-md flex-col gap-4" onSubmit={(event) => void submit(event)}>
      <div className="flex flex-col items-start gap-1.5">
        <span className="text-[12px] font-medium text-secondary">{t('Provider')}</span>
        <AppSelect
          ariaLabel={t('Provider')}
          className="w-full"
          triggerClassName="w-full"
          value={preset}
          options={[
            ...signIns.map(({ value, label }) => ({ value, label })),
            ...(gmailOffered
              ? [{ value: GMAIL, label: googleOffered ? t('Gmail, through Connectors') : 'Gmail' }]
              : []),
            ...MAIL_PRESETS.map((item) => ({ value: item.id, label: item.label })),
            { value: OTHER, label: t('Other provider') },
          ]}
          onValueChange={(next) => {
            setPreset(next)
            setAddress('')
          }}
        />
      </div>
      {signIn ? null : gmail ? (
        <GmailFields scope={scope} value={address} onChange={setAddress} />
      ) : (
        <Field label={t('Email address')}>
          <input
            className={inputClass}
            type="email"
            value={address}
            placeholder="ana@example.com"
            autoComplete="off"
            onChange={(event) => setAddress(event.target.value)}
          />
        </Field>
      )}
      <Field label={t('Your name, as recipients see it')}>
        <input
          className={inputClass}
          value={displayName}
          maxLength={80}
          onChange={(event) => setDisplayName(event.target.value.replace(/[\r\n]/gu, ' '))}
        />
      </Field>
      {!gmail && !signIn && (
        <>
          <Field label={t('App password')}>
            <input
              className={inputClass}
              type="password"
              value={password}
              maxLength={1024}
              autoComplete="new-password"
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>
          <p className="-mt-2 text-[12px] text-tertiary">
            {t(
              "Create an app password in your provider's security settings. It is not the password you sign in with.",
            )}
          </p>
        </>
      )}
      {signIn && (
        <SignIn
          key={signIn.provider}
          scope={scope}
          provider={signIn.provider}
          displayName={displayName.trim()}
          onCancel={onCancel}
        />
      )}
      {!chosen && !gmail && !signIn && (
        <>
          <ServerFields
            title={t('Incoming server (IMAP)')}
            placeholder="imap.example.com"
            value={imap}
            ports={[
              { value: '993', label: '993 · TLS' },
              { value: '143', label: '143 · STARTTLS' },
            ]}
            onChange={setImap}
          />
          <ServerFields
            title={t('Outgoing server (SMTP)')}
            placeholder="smtp.example.com"
            value={smtp}
            ports={[
              { value: '465', label: '465 · TLS' },
              { value: '587', label: '587 · STARTTLS' },
            ]}
            onChange={setSmtp}
          />
          <Field label={t('User name, if it is not the address')}>
            <input
              className={inputClass}
              value={username}
              maxLength={254}
              autoCapitalize="off"
              autoComplete="off"
              onChange={(event) => setUsername(event.target.value)}
            />
          </Field>
        </>
      )}
      {!signIn && (
        <div className="flex gap-2">
          <Button type="submit" disabled={busy || (gmail && !address)}>
            {busy ? t('Connecting…') : t('Connect account')}
          </Button>
          {onCancel && (
            <Button variant="ghost" onClick={onCancel}>
              {t('Cancel')}
            </Button>
          )}
        </div>
      )}
    </form>
  )
}

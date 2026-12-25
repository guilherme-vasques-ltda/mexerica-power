// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Plus } from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { PageCrumbs } from '../shell/PageCrumbs'

import { mailClient } from './client'
import { Field, inputClass } from './ConnectAccountForm'
import { ACCOUNT_COLORS, MAIL_LIMITS } from '../../../shared/mexerica/mail-contract'
import { describeMailError, mailError } from './errors'
import { OpenConnectors } from './GmailFields'
import { AccountDot } from './parts'
import { keepMailState, mailKeys, useMailState } from './queries'
import { askAgain, refusalOf, useRefusals } from './refusals'
import { SignIn } from './SignIn'

import type { MailScope } from './client'
import type {
  AccountColor,
  MailAccount,
  UpdateAccountBody,
} from '../../../shared/mexerica/mail-contract'

const COLOR_NAMES: Record<AccountColor, () => string> = {
  orange: () => t('Orange'),
  green: () => t('Green'),
  blue: () => t('Blue'),
  purple: () => t('Purple'),
  pink: () => t('Pink'),
  yellow: () => t('Yellow'),
  gray: () => t('Gray'),
}

function AccountCard({ scope, account }: { scope: MailScope; account: MailAccount }) {
  const [name, setName] = useState(account.displayName)
  const [password, setPassword] = useState('')
  const [changing, setChanging] = useState(account.status === 'reconnect')
  const [removing, setRemoving] = useState(false)
  const [busy, setBusy] = useState(false)
  const gmail = account.provider === 'gmail'
  const refusal = refusalOf(account, useRefusals(scope))
  const mail = useMailState(scope).data?.mail
  const canSignIn = gmail && !account.off && (mail?.signIn?.includes('gmail') ?? false)
  const lost = account.status === 'reconnect' || refusal === 'mail_sign_in_again'
  const [signingIn, setSigningIn] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const refresh = () => queryClient.invalidateQueries({ queryKey: mailKeys.all(scope) })
  const update = async (body: UpdateAccountBody) => {
    setBusy(true)
    try {
      await mailClient(scope).updateAccount(account.id, body)
      toast.success(t('Account updated'))
      if (body.password) setChanging(false)
      await refresh()
    } catch (error) {
      mailError(t("Couldn't update the account"), error)
    } finally {
      if (body.password) setPassword('')
      setBusy(false)
    }
  }
  const leaveSignIn = async () => {
    setBusy(true)
    try {
      await mailClient(scope).leaveSignIn(account.id)
      askAgain(scope, account.id)
      await refresh()
    } catch (error) {
      mailError(t("Couldn't update the account"), error)
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    try {
      await mailClient(scope).removeAccount(account.id)
      await refresh()
    } catch (error) {
      mailError(t("Couldn't remove the account"), error)
    }
  }

  return (
    <li className="space-y-3 rounded-xl border border-line-control bg-surface-raised p-4">
      <div className="flex flex-wrap items-center gap-2">
        <AccountDot color={account.color} />
        <h2 className="min-w-0 flex-1 truncate text-[14px] font-semibold text-primary">
          {account.address}
        </h2>
        <AppSelect
          size="sm"
          ariaLabel={t('Color of {account}', { account: account.address })}
          value={account.color}
          disabled={busy}
          options={ACCOUNT_COLORS.map((color) => ({
            value: color,
            label: COLOR_NAMES[color](),
          }))}
          onValueChange={(color) => void update({ color: color as AccountColor })}
        />
      </div>
      {(refusal || account.status === 'reconnect') && (
        <p className="text-[12.5px] text-status-warning" role="status">
          {refusal
            ? describeMailError(refusal)
            : t('The provider no longer accepts the password. Enter a new app password.')}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-48 flex-1">
          <Field label={t('Your name, as recipients see it')}>
            <input
              className={inputClass}
              value={name}
              maxLength={80}
              onChange={(event) => setName(event.target.value.replace(/[\r\n]/gu, ' '))}
            />
          </Field>
        </div>
        <Button
          variant="secondary"
          disabled={busy || name.trim() === account.displayName}
          onClick={() => void update({ displayName: name.trim() })}
        >
          {t('Save name')}
        </Button>
      </div>
      {changing && !gmail && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (password) void update({ password })
          }}
        >
          <div className="min-w-48 flex-1">
            <Field label={t('New app password')}>
              <input
                className={inputClass}
                type="password"
                value={password}
                maxLength={1024}
                autoComplete="new-password"
                onChange={(event) => setPassword(event.target.value)}
              />
            </Field>
          </div>
          <Button type="submit" variant="secondary" disabled={busy || !password}>
            {t('Save password')}
          </Button>
        </form>
      )}
      {canSignIn && (signingIn || (lost && account.direct)) && (
        <SignIn
          key={account.direct?.join()}
          scope={scope}
          account={account}
          onDone={() => setSigningIn(false)}
        />
      )}
      <div className="flex flex-wrap gap-2">
        {refusal && refusal !== 'mail_sign_in_again' && <OpenConnectors teamId={scope.teamId} />}
        {canSignIn && !signingIn && !(lost && account.direct) && account.direct?.length !== 3 && (
          <Button size="sm" variant="ghost" onClick={() => setSigningIn(true)}>
            {account.direct ? t('Allow more') : t('Sign in with Google')}
          </Button>
        )}
        {account.direct && mail?.providers.includes('gmail') && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setLeaving(true)}>
            {t('Use Connectors')}
          </Button>
        )}
        {!changing && !gmail && (
          <Button size="sm" variant="ghost" onClick={() => setChanging(true)}>
            {t('Change password')}
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRemoving(true)}>
          {t('Remove account')}
        </Button>
      </div>
      <ConfirmDialog
        open={leaving}
        title={t('Use Connectors for {account}?', { account: account.address })}
        description={t(
          'Mexerica gives up the access you allowed at Google, unless another account of yours here still uses it. To keep reading, this address has to be connected in Connectors. Your drafts stay.',
        )}
        confirmLabel={t('Use Connectors')}
        onClose={() => setLeaving(false)}
        onConfirm={async () => {
          setLeaving(false)
          await leaveSignIn()
        }}
      />
      <ConfirmDialog
        open={removing}
        destructive
        title={t('Remove {account}?', { account: account.address })}
        description={t(
          'Mexerica stops reading and sending with this account. Your messages stay with your email provider.',
        )}
        confirmLabel={t('Remove account')}
        onClose={() => setRemoving(false)}
        onConfirm={async () => {
          setRemoving(false)
          await remove()
        }}
      />
    </li>
  )
}

/** Turning the plugin off, with what is kept said before and in the confirmation. */
export function TurnOffEmail({ scope }: { scope: MailScope }) {
  const [asking, setAsking] = useState(false)
  const kept = t('Turning Email off keeps your accounts and drafts for when you turn it on again.')
  const turnOff = async () => {
    setAsking(false)
    try {
      keepMailState(scope, await mailClient(scope).deactivate())
      queryClient.removeQueries({ queryKey: mailKeys.lists(scope) })
    } catch (error) {
      mailError(t("Couldn't turn Email off"), error)
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <p className="max-w-prose text-secondary">{kept}</p>
      <Button variant="secondary" onClick={() => setAsking(true)}>
        {t('Turn off Email')}
      </Button>
      <ConfirmDialog
        open={asking}
        title={t('Turn off Email?')}
        description={kept}
        confirmLabel={t('Turn off Email')}
        onClose={() => setAsking(false)}
        onConfirm={turnOff}
      />
    </div>
  )
}

export function AccountsPage({
  scope,
  accounts,
  onBack,
  onAdd,
}: {
  scope: MailScope
  accounts: MailAccount[]
  onBack: () => void
  onAdd: () => void
}) {
  const full = accounts.length >= MAIL_LIMITS.accounts

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 py-8">
      <section className="mx-auto max-w-2xl space-y-6">
        <header>
          <PageCrumbs home={t('Email')} trail={[{ label: t('Accounts') }]} onHome={onBack} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-[22px] font-semibold text-primary">{t('Email accounts')}</h1>
            <Button disabled={full} onClick={onAdd}>
              <Plus className="h-3.5 w-3.5" aria-hidden />
              {t('Add account')}
            </Button>
          </div>
          {full && (
            <p className="mt-2 text-[12.5px] text-tertiary">
              {t('You already connected the maximum number of accounts.')}
            </p>
          )}
        </header>
        <ul className="space-y-3">
          {accounts.map((account) => (
            <AccountCard key={account.id} scope={scope} account={account} />
          ))}
        </ul>
        <TurnOffEmail scope={scope} />
      </section>
    </div>
  )
}

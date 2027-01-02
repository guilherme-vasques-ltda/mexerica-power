import { KeyRound, Mail } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { AppleIcon, GoogleIcon } from '../../components/BrandIcons'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { SectionHeader } from '../../views/settings/shared'

import { FileVersionsBlock } from './FileVersionsBlock'
import { RowMenu, SecurityBlock, SecurityRow } from './SecurityList'
import { TwoStepVerification } from './TwoStepVerification'

import type { AccountSocialLink, AccountSocialLinks, GoogleLinkStatus } from '../google-link'
import type { RowIcon } from './SecurityList'

const card = 'rounded-xl border border-line-control/70 bg-surface-raised px-4 py-3'
const PROVIDER_ICONS: Partial<Record<string, RowIcon>> = { google: GoogleIcon, apple: AppleIcon }
const GOOGLE: AccountSocialLink = { provider: 'google', name: 'Google', linked: false }

function needsRecentSignIn(err: unknown): boolean {
  const { code } = parseAtlasError(err)

  return code === 'reauth_required' || code === 'session_required'
}

/**
 * The ways to sign in that the server offers. Before account links, a server only knew Google,
 * so that is all this shows there; before removal, only Google can be removed.
 */
function useSignInMethods() {
  const [links, setLinks] = useState<AccountSocialLinks | null | 'loading'>('loading')
  const [google, setGoogle] = useState<GoogleLinkStatus | null>(null)

  const refresh = useCallback(() => {
    void api
      .mexericaAccountSocialLinks()
      .then(setLinks)
      .catch(() => setLinks(null))
    void api
      .atlasGoogleLinkStatus()
      .then(setGoogle)
      .catch(() => setGoogle(null))
  }, [])

  useEffect(refresh, [refresh])

  let methods: AccountSocialLink[] = []

  if (links && links !== 'loading') methods = links.providers
  else if (links === null && google && (google.available || google.linked))
    methods = [{ ...GOOGLE, linked: google.linked }]
  if (
    links &&
    links !== 'loading' &&
    google?.linked &&
    !methods.some(({ provider }) => provider === 'google')
  )
    methods = [{ ...GOOGLE, linked: true }, ...methods]
  const unlink = links !== 'loading' && links?.unlink === true
  const removable = (method: AccountSocialLink) =>
    method.linked && (unlink || method.provider === 'google')

  return {
    loading: links === 'loading',
    legacy: links === null,
    methods,
    removable,
    unlink,
    refresh,
  }
}

function SignInMethods({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  const { loading, legacy, methods, removable, unlink, refresh } = useSignInMethods()
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<AccountSocialLink | null>(null)
  const [signInAgain, setSignInAgain] = useState(false)

  async function run(work: () => Promise<unknown>, done: string, failed: string) {
    setBusy(true)
    try {
      await work()
      toast.success(done)
    } catch (err) {
      if (needsRecentSignIn(err)) setSignInAgain(true)
      else toast.apiError(failed, err)
    } finally {
      setBusy(false)
      refresh()
    }
  }

  const connect = (method: AccountSocialLink) =>
    run(
      () =>
        legacy ? api.atlasConnectGoogle() : api.mexericaConnectAccountSocialLink(method.provider),
      t('Sign-in method connected'),
      t('Could not connect sign-in method'),
    )
  const remove = (method: AccountSocialLink) =>
    run(
      () =>
        unlink ? api.mexericaRemoveAccountSocialLink(method.provider) : api.atlasDisconnectGoogle(),
      t('Sign-in method removed'),
      t('Could not remove sign-in method'),
    )

  return (
    <div>
      {signInAgain && (
        <div className={`${card} mb-3`}>
          <p className="text-[13px] text-main">
            {t('Sign out and sign in again to change sign-in methods.')}
          </p>
          <p className="mt-1 text-[12.5px] text-tertiary">
            {t('For your security, this needs a sign-in from the last 10 minutes.')}
          </p>
          <Button type="button" size="sm" className="mt-3" onClick={onSignOut}>
            {t('Sign out and sign in again')}
          </Button>
        </div>
      )}
      <SecurityBlock title={t('Sign-in methods')}>
        <SecurityRow icon={Mail} name={t('Email code')} detail={email} />
        {loading && <div aria-busy="true" className="my-3 h-10 rounded-lg bg-surface-muted" />}
        {methods.map((method) => (
          <SecurityRow
            key={method.provider}
            icon={PROVIDER_ICONS[method.provider] ?? KeyRound}
            name={method.name}
            detail={method.linked ? t('Connected') : t('Not connected')}
            action={
              !method.linked ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void connect(method)}
                >
                  {t('Connect')}
                </Button>
              ) : (
                removable(method) && (
                  <RowMenu
                    label={t('More for {name}', { name: method.name })}
                    items={[
                      {
                        label: t('Remove'),
                        destructive: true,
                        disabled: busy,
                        onClick: () => setRemoving(method),
                      },
                    ]}
                  />
                )
              )
            }
          />
        ))}
      </SecurityBlock>
      <ConfirmDialog
        open={removing !== null}
        title={t('Remove {name} sign-in?', { name: removing?.name ?? '' })}
        description={t(
          'You can still sign in with the email code, and connect {name} again whenever you want.',
          { name: removing?.name ?? '' },
        )}
        confirmLabel={t('Remove')}
        destructive
        onConfirm={() => {
          if (removing) void remove(removing)
        }}
        onClose={() => setRemoving(null)}
      />
    </div>
  )
}

/** Settings → Security: every way to sign in, the second step, passkeys and file versions. */
export function SecuritySection({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  return (
    <div>
      <SectionHeader
        title={t('Security')}
        description={t('How you confirm it’s you when you sign in')}
      />
      <SignInMethods email={email} onSignOut={onSignOut} />
      <TwoStepVerification onSignOut={onSignOut} />
      <FileVersionsBlock />
    </div>
  )
}

import { Input } from '@base-ui/react/input'
import { CircleUserRound, Check } from 'lucide-react'
import { useState } from 'react'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { BrowserData } from './BrowserData'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { BROWSER_HOME_URL } from '../../lib/browserUrl'
import { openPages } from './dock'
import { eraseLibrary, library } from './library'
import { Pages } from './Pages'
import type {
  BrowserProfile,
  ProfileRequest,
  ProfileResult,
} from '../../../shared/mexerica/browser-profiles'
import type { WebviewTag } from 'electron'
import type { RefObject } from 'react'

type Props = {
  team: string
  user: string
  tabId: string
  profile: BrowserProfile
  guestId: number | null
  address: string
  view: RefObject<WebviewTag | null>
  /** A narrow toolbar shows the icon alone. */
  compact?: boolean
}
export type Action = ProfileRequest extends infer R
  ? R extends ProfileRequest
    ? Omit<R, 'team' | 'user'>
    : never
  : never
export function ProfileMenu({
  team,
  user,
  tabId,
  profile,
  guestId,
  address,
  view,
  compact,
}: Props) {
  const [open, show] = useState(false)
  const [result, update] = useState<ProfileResult>()
  const [section, choose] = useState('profiles')
  const [name, input] = useState('')
  const [busy, wait] = useState(false)
  const { id, kind } = profile
  const bot = kind === 'bot'
  const persistent = kind !== 'temporary' && !bot
  const origin = URL.parse(address)?.origin
  const close = () => show(false)
  const current = result?.profiles.find((p) => p.id === id) ?? profile
  const label = t('Browser profiles')

  function launch(next: BrowserProfile) {
    openPages(tabId, next, [{ label: '', url: library(next.id).home ?? BROWSER_HOME_URL }])
    close()
  }
  async function run(request: Action) {
    wait(true)
    try {
      const selected = ['create', 'temporary', 'legacy'].includes(request.action) ? undefined : id
      const answer = await window.api.browserProfile({ id: selected, ...request, team, user })

      update(answer)
      if (['create', 'temporary', 'legacy'].includes(request.action)) launch(answer.current)
      if (
        request.action === 'remove' &&
        request.id &&
        !answer.profiles.some((p) => p.id === request.id)
      )
        eraseLibrary(request.id)
      if (request.action === 'clear' || request.action === 'permit') toast.success(t('Done'))
      input('')
    } catch (error) {
      toast.apiError(t('Could not save profile'), error, {
        fallback:
          request.action === 'remove' ? t('Close the profile tabs first.') : t('Try again.'),
      })
    } finally {
      wait(false)
    }
  }
  const sections = [
    ['profiles', label],
    ['pages', t('Browser tabs')],
    ['site', t('Browser data')],
  ]

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        title={label}
        aria-label={label}
        onClick={() => {
          choose('profiles')
          show(true)
          void run({ action: 'list' })
        }}
      >
        <CircleUserRound className="size-4" />
        {!compact && <bdi className="max-w-24 truncate">{current.name}</bdi>}
      </Button>
      <Modal open={open} title={current.name} description={origin} onClose={close} width={556}>
        <div className="flex flex-col gap-4 px-5 pb-5 text-[13px]">
          <div className="flex flex-wrap gap-1">
            {sections
              .filter(([k]) => !bot || k === 'profiles')
              .map(([k, text]) => (
                <Button
                  key={k}
                  size="sm"
                  variant={section === k ? 'secondary' : 'ghost'}
                  aria-pressed={section === k}
                  onClick={() => choose(k)}
                >
                  {text}
                </Button>
              ))}
          </div>
          {section === 'profiles' && (
            <>
              {bot && <p>{t('Sign in during a private pause.')}</p>}
              {!result && !busy && (
                <Button size="sm" variant="secondary" onClick={() => void run({ action: 'list' })}>
                  {t('Retry')}
                </Button>
              )}
              <div className="max-h-60 space-y-1 overflow-y-auto">
                {result?.profiles.map((p) => (
                  <div className="flex items-center gap-1" key={p.id}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="min-w-0 flex-1 justify-start"
                      disabled={busy || p.kind === 'bot'}
                      onClick={() => launch(p)}
                    >
                      {id === p.id && <Check className="size-4 text-action-primary" />}
                      <bdi className="truncate">{p.name}</bdi>
                    </Button>
                    {p.kind === 'bot' && (
                      <Button
                        variant="ghost"
                        size="xs"
                        disabled={busy}
                        onClick={() => void run({ action: 'clear', id: p.id })}
                      >
                        {t('Clear cache')}
                      </Button>
                    )}
                    {p.id !== id && ['bot', 'work'].includes(p.kind) && (
                      <Button
                        variant="ghost"
                        size="xs"
                        disabled={busy}
                        onClick={() => void run({ action: 'remove', id: p.id })}
                      >
                        {t('Delete profile')}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <Input
                  className={fieldClass + ' h-8 min-w-0 flex-1'}
                  maxLength={60}
                  aria-label={t('Name')}
                  placeholder={t('Name')}
                  value={name}
                  onChange={(e) => input(e.target.value)}
                />
                {kind !== 'temporary' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy || !name.trim()}
                    onClick={() => void run({ action: 'rename', name })}
                  >
                    {t('Rename')}
                  </Button>
                )}
                <Button
                  size="sm"
                  disabled={busy || !name.trim()}
                  onClick={() => void run({ action: 'create', name })}
                >
                  {t('Create')}
                </Button>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void run({ action: 'temporary' })}
                >
                  {t('Temporary')}
                </Button>
                {result?.canClaim && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => void run({ action: 'legacy' })}
                  >
                    {t('Previous browser')}
                  </Button>
                )}
              </div>
            </>
          )}
          {section === 'pages' && (
            <Pages profile={profile} tabId={tabId} close={close} address={address} />
          )}
          {section === 'site' && (
            <BrowserData
              address={address}
              view={view}
              guestId={guestId}
              id={id}
              tabId={tabId}
              busy={busy}
              persistent={persistent}
              run={run}
            />
          )}
        </div>
      </Modal>
    </>
  )
}

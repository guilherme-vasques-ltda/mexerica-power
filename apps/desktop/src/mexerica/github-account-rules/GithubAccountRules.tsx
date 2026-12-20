import { Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { fieldClass, InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { useGithubAccountRules, useSaveGithubAccountRules } from './use-github-account-rules'

import type { GithubAccountRuleScope, GithubAccountRules, GithubAccountRulesView } from './contract'

type DraftException = {
  key: number
  scope: GithubAccountRuleScope
  target: string
  connectionId: string
}

const accountOptions = (view: GithubAccountRulesView, selected?: string) => {
  const options = view.accounts.map((account) => ({ value: account.id, label: account.login }))

  return selected && !options.some((option) => option.value === selected)
    ? [{ value: selected, label: t('Account unavailable'), disabled: true }, ...options]
    : options
}

const ROW_GRID = 'grid grid-cols-[8rem_minmax(0,1fr)_10rem_2rem] items-center gap-2'

function StaleWarning({ short = false }: { short?: boolean }) {
  return (
    <p role="status" className="text-[12px] text-warning">
      {short
        ? t('Reconnect this account or pick another.')
        : t('Reconnect this account or pick another. Until then, the Bot asks which one to use.')}
    </p>
  )
}

function ExceptionRow({
  exception,
  view,
  disabled,
  stale,
  onChange,
  onRemove,
}: {
  exception: DraftException
  view: GithubAccountRulesView
  disabled: boolean
  stale: boolean
  onChange: (next: DraftException) => void
  onRemove: () => void
}) {
  const scopeLabel =
    exception.scope === 'owner' ? t('Owner|githubScope') : t('Repository|githubScope')

  return (
    <div className="space-y-1">
      <div className={ROW_GRID}>
        <AppSelect
          ariaLabel={scopeLabel}
          value={exception.scope}
          disabled={disabled}
          onValueChange={(scope) =>
            onChange({ ...exception, scope: scope as GithubAccountRuleScope })
          }
          options={[
            { value: 'owner', label: t('Owner|githubScope') },
            { value: 'repo', label: t('Repository|githubScope') },
          ]}
          size="sm"
        />
        <InputGroup className="min-w-0">
          <InputGroupInput
            aria-label={t('Owner or repository name')}
            className={`${fieldClass} h-8`}
            placeholder={exception.scope === 'owner' ? t('owner') : t('owner/repo')}
            value={exception.target}
            disabled={disabled}
            onChange={(event) => onChange({ ...exception, target: event.target.value })}
          />
        </InputGroup>
        <AppSelect
          ariaLabel={t('Account')}
          value={exception.connectionId}
          disabled={disabled}
          onValueChange={(connectionId) => onChange({ ...exception, connectionId })}
          options={accountOptions(view, exception.connectionId)}
          size="sm"
        />
        <IconButton
          label={t('Remove exception')}
          size="sm"
          disabled={disabled}
          icon={<Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />}
          onClick={onRemove}
        />
      </div>
      {stale && <StaleWarning short />}
    </div>
  )
}

function RulesForm({
  teamId,
  view,
  onSaved,
}: {
  teamId: string
  view: GithubAccountRulesView
  onSaved: () => void
}) {
  const save = useSaveGithubAccountRules(teamId)
  const [enabled, setEnabled] = useState(view.rules.enabled)
  const [defaultConnectionId, setDefaultConnectionId] = useState(view.rules.defaultConnectionId)
  const nextKey = useRef(view.rules.exceptions.length)
  const [exceptions, setExceptions] = useState<DraftException[]>(() =>
    view.rules.exceptions.map((exception, index) => ({ ...exception, key: index })),
  )
  const stale = (connectionId: string | null) =>
    connectionId !== null &&
    !view.accounts.some((account) => account.id === connectionId && account.status === 'connected')
  const body: GithubAccountRules = {
    enabled,
    defaultConnectionId,
    exceptions: exceptions.map(({ scope, target, connectionId }) => ({
      scope,
      target,
      connectionId,
    })),
    revision: view.rules.revision,
  }
  const changed =
    JSON.stringify({ ...body, revision: undefined }) !==
    JSON.stringify({ ...view.rules, revision: undefined })
  const busy = save.isPending

  const firstAccount = view.accounts.at(0)?.id ?? ''
  const addException = () => {
    const key = nextKey.current

    nextKey.current += 1
    setExceptions((current) => [
      ...current,
      {
        key,
        scope: 'owner',
        target: '',
        connectionId: defaultConnectionId ?? firstAccount,
      },
    ])
  }

  return (
    <section className="mt-6 max-w-2xl space-y-3" aria-label={t('Which account to use')}>
      <div className="space-y-1">
        <h2 className="text-sm font-medium text-main">{t('Which account to use')}</h2>
        <p className="text-[12.5px] text-secondary">
          {t(
            'When a Bot uses your GitHub, it follows these rules: first the repository, then the owner, then the default account.',
          )}
        </p>
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-[12.5px] text-main">
          {t('Choose the account by owner or repository')}
        </span>
        <Switch
          checked={enabled}
          onChange={setEnabled}
          disabled={busy}
          label={t('Choose the account by owner or repository')}
        />
      </div>
      <div className="space-y-1">
        <p className="text-xs text-secondary">{t('Default account')}</p>
        <AppSelect
          className="max-w-xs"
          ariaLabel={t('Default account')}
          value={defaultConnectionId ?? 'none'}
          disabled={!enabled || busy}
          onValueChange={(value) => setDefaultConnectionId(value === 'none' ? null : value)}
          options={[
            { value: 'none', label: t('Ask each time') },
            ...accountOptions(view, defaultConnectionId ?? undefined),
          ]}
          size="sm"
        />
        {stale(defaultConnectionId) && <StaleWarning />}
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-secondary">{t('Exceptions')}</p>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={!enabled || busy || view.accounts.length === 0}
            onClick={addException}
          >
            {t('Add exception')}
          </Button>
        </div>
        {exceptions.length === 0 ? (
          <p className="text-xs text-tertiary">
            {t('No exceptions. The default account applies to everything.')}
          </p>
        ) : (
          <div className={`${ROW_GRID} text-xs text-secondary`} aria-hidden="true">
            <span>{t('Type|githubRule')}</span>
            <span>{t('Name|githubRule')}</span>
            <span>{t('Account to use')}</span>
          </div>
        )}
        {exceptions.map((exception) => (
          <ExceptionRow
            key={exception.key}
            exception={exception}
            view={view}
            disabled={!enabled || busy}
            stale={stale(exception.connectionId)}
            onChange={(next) =>
              setExceptions((current) =>
                current.map((item) => (item.key === next.key ? next : item)),
              )
            }
            onRemove={() =>
              setExceptions((current) => current.filter((item) => item.key !== exception.key))
            }
          />
        ))}
      </div>
      <div>
        <Button
          type="button"
          size="sm"
          disabled={!changed || busy}
          onClick={() => void save.mutateAsync(body).then(onSaved, () => null)}
        >
          {busy ? t('Saving…') : t('Save rules')}
        </Button>
      </div>
    </section>
  )
}

/**
 * The member's GitHub account rules: shown with two or more accounts, or while saved rules remain;
 * hidden on an old server or with the server switch off.
 */
export function GithubAccountRules({ teamId }: { teamId: string }) {
  const query = useGithubAccountRules(teamId)
  // A failed save keeps the draft; only a saved one starts the form again from the server.
  const [saves, setSaves] = useState(0)
  const view = query.data

  if (!view) return null
  const hasRules = view.rules.defaultConnectionId !== null || view.rules.exceptions.length > 0

  if (view.accounts.length < 2 && !hasRules) return null

  return (
    <RulesForm
      key={`${teamId}:${String(saves)}`}
      teamId={teamId}
      view={view}
      onSaved={() => setSaves((count) => count + 1)}
    />
  )
}

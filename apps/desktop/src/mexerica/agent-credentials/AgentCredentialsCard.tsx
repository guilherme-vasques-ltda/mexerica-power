import { KeyRound, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog.tsx'
import { Button } from '../../components/ui/button.tsx'
import { IconButton } from '../../components/ui/icon-button.tsx'
import { Switch } from '../../components/ui/Switch.tsx'
import { toast } from '../../components/ui/toast.ts'
import { t } from '../../i18n/index.ts'
import { LoadFailed, SectionHeader } from '../../views/settings/shared.tsx'

import { CredentialDialog } from './CredentialDialog.tsx'

import type { CredentialInput, CredentialMeta } from '../../../shared/mexerica/agent-credentials.ts'

const CARD = 'rounded-lg border border-line-control/70 bg-surface'

/** Credentials the person authorizes for one address; the key is typed once and never shown. */
export function AgentCredentialsCard() {
  const [items, setItems] = useState<CredentialMeta[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [editing, setEditing] = useState<CredentialMeta | 'new' | null>(null)
  const [removing, setRemoving] = useState<CredentialMeta | null>(null)

  useEffect(() => {
    let cancelled = false

    window.api
      .mexericaAgentCredentialsList()
      .then((list) => {
        if (cancelled) return
        setItems(list)
        setFailed(false)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setFailed(true)
        toast.apiError(t('Could not load credentials'), error)
      })

    return () => {
      cancelled = true
    }
  }, [attempt])

  async function save(input: CredentialInput) {
    setItems(await window.api.mexericaAgentCredentialsSave(input))
    toast.success(t('Credential saved'))
  }

  async function setActive(item: CredentialMeta, active: boolean) {
    try {
      setItems(await window.api.mexericaAgentCredentialsSetActive(item.name, active))
    } catch (error) {
      toast.apiError(t('Could not change the credential'), error)
    }
  }

  async function remove(item: CredentialMeta) {
    setRemoving(null)
    try {
      setItems(await window.api.mexericaAgentCredentialsRemove(item.name))
      toast.success(t('Credential removed'))
    } catch (error) {
      toast.apiError(t('Could not remove the credential'), error)
    }
  }

  return (
    <div className="mt-10">
      <SectionHeader
        sub
        title={t('Credentials for integrations')}
        description={t(
          'Authorize a key for one address. Your Bots can ask Mexerica to call that address with it. The key is not handed to the Bots, and Mexerica refuses any answer that carries the key in a form it recognizes.',
        )}
      />
      {failed && !items && (
        <LoadFailed
          message={t('Could not load credentials')}
          onRetry={() => setAttempt((n) => n + 1)}
        />
      )}
      {items && (
        <div className="space-y-2">
          {items.length === 0 && (
            <p className="text-[13px] text-tertiary">
              {t('No credentials yet. Add one so a Bot can use an integration.')}
            </p>
          )}
          {items.map((item) => (
            <div key={item.name} className={`${CARD} flex items-start gap-3 px-4 py-3`}>
              <div className="min-w-0 flex-1">
                <div className="truncate font-mono text-[13px] text-main">{item.name}</div>
                <p className="mt-0.5 break-all text-[12px] text-tertiary">
                  {item.origin}
                  {item.pathPrefix === '/' ? '' : item.pathPrefix} · {item.methods.join(', ')} ·{' '}
                  {item.delivery.kind === 'bearer' ? 'Authorization: Bearer' : item.delivery.name}
                </p>
                <p className="mt-0.5 text-[12px] text-tertiary">
                  {item.active ? t('Active') : t('Revoked')}
                </p>
              </div>
              <Switch
                checked={item.active}
                label={`${item.name}: ${t('Active')}`}
                onChange={(active) => void setActive(item, active)}
              />
              <IconButton
                label={t('Replace key')}
                icon={<KeyRound aria-hidden />}
                onClick={() => setEditing(item)}
              />
              <IconButton
                label={t('Remove')}
                icon={<Trash2 aria-hidden />}
                onClick={() => setRemoving(item)}
              />
            </div>
          ))}
          <Button variant="secondary" size="sm" onClick={() => setEditing('new')}>
            <Plus aria-hidden size={14} />
            {t('Add credential')}
          </Button>
        </div>
      )}
      {editing && (
        <CredentialDialog
          current={editing === 'new' ? undefined : editing}
          onSave={save}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        title={t('Remove {name}?', { name: removing?.name ?? '' })}
        description={t('Its key is deleted from this computer and Bots can no longer use it.')}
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

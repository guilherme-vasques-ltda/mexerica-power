// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ExternalLink } from 'lucide-react'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { RUNTIME_INSTANCES_CHANGED } from '../../hooks/useRuntimeInstances'
import { useThisComputer } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { SectionHeader } from '../../views/settings/shared'
import { cardActions } from '../engine/cardActions'
import { useEngineCapability } from '../engine/useEngineEnabled'
import { useEngineOffer } from '../engine/useEngineOffer'

import { useBotsOn } from './bots'
import { CardGrid } from './CardGrid'
import { cardName } from './cardName'
import { CONNECT_AI_PROVIDERS } from './catalog'
import { dropDraft, keepDraft, leftDraft } from './connectAiDraft'
import { ConnectedCard, ConnectionFields, ManagedModelPicker } from './ConnectAiParts'
import { ConnectionChecks } from './ConnectionChecks'
import { useMexericaAiModels } from './mexerica-ai-offer'
import { useCardProfiles } from './useCardProfiles'
import { hostOf, useConnectionChecks } from './verifyKey'

import type { CardId, CardsDraft } from './connectAiDraft'
import type { LocalEngine } from '../engine/contract'

type Props = {
  teamId: string | undefined
  /** Inside a step that has its own heading: no title and no intro. */
  bare?: boolean
  /** A card was just connected, as the runtime it added. */
  onConnected?: (runtimeId: string) => void
}

export function ConnectAiSection(props: Props) {
  const user = useCurrentUser()

  return <Cards key={user?.id} {...props} />
}

function Cards({ teamId, bare = false, onConnected }: Props) {
  const here = useThisComputer()
  const offer = useEngineOffer()
  const { profiles, confirmed, pending } = useCardProfiles(teamId, offer.data, here)
  const { available: enabled, checking } = useEngineCapability()
  const managedOffer = useMexericaAiModels(enabled)
  const models = managedOffer.data ?? []
  const [cards, setCards] = useState<CardsDraft>(leftDraft)
  const [managedChoice, setManagedChoice] = useState('')
  const [key, setKey] = useState('')
  const [adding, setAdding] = useState(false)
  const [replaceId, setReplaceId] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [removeId, setRemoveId] = useState<string>()
  const { selected, url, model } = cards
  const managedModel = managedChoice || models[0] || ''
  const managedAvailable = models.includes(managedModel)
  const entry = CONNECT_AI_PROVIDERS.find((provider) => provider.id === selected)
  const connections = profiles
    .filter((row) => row.card === selected)
    .sort((a, b) => (a.number ?? 1) - (b.number ?? 1))
  const embedded = connections.find((row) => row.instanceId === replaceId)
  const managed = selected === 'mexerica' ? connections[0] : undefined
  const removing = connections.find((row) => row.instanceId === removeId)
  const name =
    selected === 'mexerica'
      ? cardName(selected)
      : (embedded?.label ?? entry?.name ?? (hostOf(url) || cardName('other')))
  const bots = useBotsOn(teamId, embedded?.runtimeId)
  const affected = useBotsOn(teamId, removing?.runtimeId)
  const asksKey =
    selected !== null &&
    selected !== 'mexerica' &&
    (adding || Boolean(embedded) || !connections.length)

  const checks = useConnectionChecks(entry, url, key.trim(), model, enabled && asksKey)
  const value = checks.value
  const change = (next: CardsDraft) => {
    setCards(next)
    keepDraft(next)
  }

  const closeEditor = () => {
    setKey('')
    setAdding(false)
    setReplaceId(undefined)
  }

  const pick = (id: CardId) => {
    if (saving) return
    closeEditor()
    checks.setCustom('openai-chat')
    setManagedChoice('')
    change({ ...cards, selected: selected === id ? null : id, model: '' })
  }

  const edit = (profile?: LocalEngine['profiles'][number]) => {
    setKey('')
    setAdding(!profile)
    setReplaceId(profile?.instanceId)
    checks.setCustom(profile?.protocol ?? 'openai-chat')
    change({ ...cards, url: '', model: profile?.model ?? '' })
  }

  const done = () => {
    closeEditor()
    dropDraft()
    window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
  }

  const { save, remove, rename } = cardActions({
    here,
    teamId,
    selected,
    value,
    managedModel,
    offer,
    embedded,
    name,
    setSaving,
    onConnected,
    done,
  })

  return (
    <div>
      {!bare && (
        <SectionHeader
          title={t('Connect your AI')}
          description={t(
            'Pick an AI and paste its key. Your Bots on this computer can then use it. The key is tested before it is saved and kept only in this computer’s secure credential store.',
          )}
        />
      )}
      <div className="space-y-4">
        {enabled ? (
          <CardGrid
            selected={selected}
            connected={confirmed.map((item) => item.card)}
            saved={profiles.map((item) => item.card)}
            offered={models.length > 0 || profiles.some((item) => item.card === 'mexerica')}
            onPick={pick}
          />
        ) : (
          <p role="status">
            {checking
              ? t('Checking connection…')
              : t(
                  'This server is not offering Mexerica Engine for this computer. Ask your server administrator to check that it is enabled and supports your system.',
                )}
          </p>
        )}
        {selected === 'mexerica' && enabled && (
          <p className="text-xs leading-5 text-secondary">
            {t('Mexerica AI needs no key: it uses your account.')}
          </p>
        )}
        {selected === 'mexerica' && !managed && offer.data && models.length > 0 && (
          <ManagedModelPicker
            models={models}
            model={managedModel}
            saving={saving}
            choose={setManagedChoice}
          />
        )}
        {(offer.isError || (managed && !pending && !confirmed.includes(managed))) && (
          <p role="status">
            {offer.unsupportedLinux
              ? t(
                  'Mexerica Engine requires glibc 2.36 or later on Linux. Systems using musl are not supported.',
                )
              : t('Engine unavailable')}
          </p>
        )}
        {selected === 'mexerica' && offer.data && (
          <Button
            size="sm"
            type="button"
            disabled={saving || !teamId || !here || (!managed && !managedAvailable)}
            onClick={() => {
              if (managed) setRemoveId(managed.instanceId)
              else void save().then(() => managedOffer.refetch())
            }}
          >
            {managed ? t('Remove') : t('Connect Mexerica AI')}
          </Button>
        )}
        {enabled && selected !== 'mexerica' && connections.length > 0 && (
          <div className="space-y-2">
            <ul className="space-y-2" aria-label={t('Connections')}>
              {connections.map((row) => (
                <ConnectedCard
                  key={row.instanceId}
                  profile={row}
                  teamId={teamId}
                  ready={confirmed.includes(row)}
                  disabled={saving || asksKey}
                  onRename={(label) => rename(row.instanceId, label)}
                  onReplace={() => edit(row)}
                  onRemove={() => setRemoveId(row.instanceId)}
                />
              ))}
            </ul>
            {!asksKey && (
              <Button
                size="sm"
                type="button"
                disabled={saving || !here || !teamId}
                onClick={() => edit()}
              >
                {t('Add connection')}
              </Button>
            )}
          </div>
        )}
        {asksKey && enabled && (
          <>
            <ConnectionFields {...{ cards, saving, change, setKey }} apiKey={key} />
            {entry?.keysUrl && (
              <a
                href={entry.keysUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex w-fit items-center gap-1.5 text-xs text-secondary hover:text-main hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {t('Where do I get the key?')}
              </a>
            )}
            <ConnectionChecks
              checks={checks}
              name={name}
              model={model}
              fixedModel={embedded?.model}
              saving={saving}
              other={selected === 'other'}
              choose={(next) => change({ ...cards, model: next })}
            />
            {embedded && bots.length > 0 && (
              <p className="text-xs text-secondary">
                {t('These Bots switch to the new key when you save: {bots}', {
                  bots: bots.join(', '),
                })}
              </p>
            )}
            <div className="flex justify-end gap-2">
              {(adding || embedded) && (
                <Button size="sm" variant="ghost" type="button" onClick={closeEditor}>
                  {t('Cancel')}
                </Button>
              )}
              <Button
                size="sm"
                type="button"
                disabled={!value || saving || !here || !teamId || !offer.data}
                onClick={() => void save()}
              >
                {saving ? t('Saving…') : t('Save')}
              </Button>
            </div>
          </>
        )}
      </div>
      <AppAlertDialog
        open={Boolean(removing)}
        destructive
        title={t('Remove {name}?', { name: removing?.label ?? '' })}
        description={
          affected.length
            ? t('These Bots use {name} and will need another AI: {bots}', {
                name: removing?.label ?? '',
                bots: affected.join(', '),
              })
            : t('{name} and its key are removed from this computer.', {
                name: removing?.label ?? '',
              })
        }
        confirmLabel={t('Remove')}
        onConfirm={() => removing && remove(removing.instanceId)}
        onClose={() => setRemoveId(undefined)}
      />
    </div>
  )
}

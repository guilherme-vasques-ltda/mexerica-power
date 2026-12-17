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
  const [replacing, setReplacing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState(false)
  const { selected, url, model } = cards
  const managedModel = managedChoice || models[0] || ''
  const managedAvailable = models.includes(managedModel)
  const entry = CONNECT_AI_PROVIDERS.find((provider) => provider.id === selected)
  const primary = profiles.find((row) => row.card === selected)
  const embedded = primary
  const link = embedded
  const name =
    selected === 'mexerica'
      ? cardName(selected)
      : (embedded?.label ?? entry?.name ?? (hostOf(url) || cardName('other')))
  const bots = useBotsOn(teamId, link?.runtimeId)
  const asksKey = selected !== null && selected !== 'mexerica' && (!link || replacing)

  const checks = useConnectionChecks(entry, url, key.trim(), model, enabled && asksKey)
  const value = checks.value
  const change = (next: CardsDraft) => {
    setCards(next)
    keepDraft(next)
  }

  const pick = (id: CardId) => {
    setKey('')
    setReplacing(false)
    setManagedChoice('')
    change({ ...cards, selected: selected === id ? null : id, model: '' })
  }

  const done = () => {
    setKey('')
    setReplacing(false)
    dropDraft()
    window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
  }

  const { save, remove } = cardActions({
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
            offered={models.length > 0}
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
        {selected === 'mexerica' && !embedded && offer.data && models.length > 0 && (
          <ManagedModelPicker
            models={models}
            model={managedModel}
            saving={saving}
            choose={setManagedChoice}
          />
        )}
        {(offer.isError || (embedded && !pending && !confirmed.includes(embedded))) && (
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
            disabled={saving || !teamId || !here || (!embedded && !managedAvailable)}
            onClick={() => {
              if (embedded) setRemoving(true)
              else void save().then(() => managedOffer.refetch())
            }}
          >
            {embedded ? t('Remove') : t('Connect Mexerica AI')}
          </Button>
        )}
        {link && selected !== 'mexerica' && !replacing && (
          <ConnectedCard
            name={name}
            host={undefined}
            bots={bots}
            onReplace={() => {
              if (selected === 'other') {
                const protocol = embedded?.protocol

                checks.setCustom(protocol === 'anthropic-messages' ? protocol : 'openai-chat')
              }
              change({
                ...cards,
                url: selected === 'other' ? '' : url,
                model: embedded?.model ?? '',
              })
              setReplacing(true)
            }}
            onRemove={() => setRemoving(true)}
          />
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
              saving={saving}
              other={selected === 'other'}
              choose={(next) => change({ ...cards, model: next })}
            />
            {link && bots.length > 0 && (
              <p className="text-xs text-secondary">
                {t('These Bots switch to the new key when you save: {bots}', {
                  bots: bots.join(', '),
                })}
              </p>
            )}
            <div className="flex justify-end gap-2">
              {replacing && (
                <Button
                  size="sm"
                  variant="ghost"
                  type="button"
                  onClick={() => {
                    setKey('')
                    setReplacing(false)
                  }}
                >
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
        open={removing}
        destructive
        title={t('Remove {name}?', { name })}
        description={
          bots.length
            ? t('These Bots use {name} and will need another AI: {bots}', {
                name,
                bots: bots.join(', '),
              })
            : t('{name} and its key are removed from this computer.', { name })
        }
        confirmLabel={t('Remove')}
        onConfirm={remove}
        onClose={() => setRemoving(false)}
      />
    </div>
  )
}

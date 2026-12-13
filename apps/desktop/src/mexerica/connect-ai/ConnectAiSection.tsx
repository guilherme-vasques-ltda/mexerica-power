// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { ExternalLink } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'
import { RUNTIME_INSTANCES_CHANGED } from '../../hooks/useRuntimeInstances'
import { useThisComputer } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { ConnectionPicker } from '../engine/ConnectionPicker'
import { cardActions } from '../engine/cardActions'
import { useEngineOffer } from '../engine/useEngineOffer'
import { urlProblem } from '../../views/settings/customProviderDraft'
import { SectionHeader } from '../../views/settings/shared'
import { inputClasses } from '../../views/settings/styles'

import { CardGrid } from './CardGrid'
import { cardName } from './cardName'
import { CONNECT_AI_PROVIDERS } from './catalog'
import { dropDraft, keepDraft, leftDraft } from './connectAiDraft'
import { ConnectedCard, Field } from './ConnectAiParts'
import { useMexericaAiOffered } from './mexerica-ai-offer'
import { useBotsOn } from './bots'
import { useConnectAiLinks } from './state'
import { StatusLine } from './StatusLine'
import { hostOf, verify } from './verifyKey'

import type { CardId, CardsDraft } from './connectAiDraft'
import type { Status } from './verifyKey'
import type { CustomProviderInput } from '../../api'

const CHECK_DELAY_MS = 600

/**
 * The AIs this computer's Bots can use, as cards: the person picks one and pastes the key, which
 * is tested as it is typed. Saving adds a runtime of the card's own, named after it,
 * with its own folder, key and sessions; the OpenCode the person set up stays as it is.
 */
export function ConnectAiSection({
  teamId,
  bare = false,
  onConnected,
}: {
  teamId: string | undefined
  /** Inside a step that has its own heading: no title and no intro. */
  bare?: boolean
  /** A card was just connected, as the runtime it added. */
  onConnected?: (runtimeId: string) => void
}) {
  const here = useThisComputer()
  const user = useCurrentUser()
  const links = useConnectAiLinks()
  const offer = useEngineOffer()
  const profiles = offer.data?.profiles.filter((profile) => profile.primary) ?? []
  const providers = useLocalRuntimeState()?.instanceProviders
  const offered = useMexericaAiOffered()
  const [cards, setCards] = useState<CardsDraft>(leftDraft)
  const [key, setKey] = useState('')
  const [replacing, setReplacing] = useState(false)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [value, setValue] = useState<CustomProviderInput>()
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState(false)
  const runs = useRef(0)
  const { selected, url, model } = cards
  const entry = CONNECT_AI_PROVIDERS.find((provider) => provider.id === selected)
  const [external, setExternal] = useState(false)
  const primary = profiles.find((row) => row.card === selected)
  const other = links.find((item) => item.card === selected)
  const embedded = external && other ? undefined : primary
  const link = embedded ?? other
  const saved = link ? providers?.[link.instanceId] : undefined
  const name = embedded?.label ?? entry?.name ?? (hostOf(url) || saved?.name || cardName('other'))
  const bots = useBotsOn(teamId, link?.runtimeId)
  const asksKey = selected !== null && selected !== 'mexerica' && (!link || replacing)

  const change = (next: CardsDraft) => {
    setCards(next)
    setStatus({ kind: 'idle' })
    setValue(undefined)
    keepDraft(next)
  }

  useEffect(() => {
    const typed = key.trim()
    const run = ++runs.current

    if (!typed || !asksKey) return
    if (selected === 'other' && (!url.trim() || urlProblem(url, true))) return
    const timer = setTimeout(() => {
      setStatus({ kind: 'checking' })
      void verify(entry, url, model, typed).then((result) => {
        if (run !== runs.current) return
        setStatus(result.status)
        setValue(result.value)
      })
    }, CHECK_DELAY_MS)

    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, selected, url, model, asksKey])

  const pick = (id: CardId) => {
    setExternal(false)
    setKey('')
    setReplacing(false)
    change({ ...cards, selected: selected === id ? null : id, model: '' })
  }

  const done = () => {
    setKey('')
    setReplacing(false)
    setStatus({ kind: 'idle' })
    setValue(undefined)
    dropDraft()
    window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
  }

  const { save, remove } = cardActions({
    here,
    teamId,
    userId: user?.id,
    selected,
    value,
    link,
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
        <CardGrid
          selected={selected}
          connected={[...links, ...profiles].map((item) => item.card)}
          offered={offered}
          onPick={pick}
        />
        {selected === 'mexerica' && (
          <p className="text-xs leading-5 text-secondary">
            {t('Mexerica AI needs no key: it uses your account.')}
          </p>
        )}
        {(offer.isError || (embedded && !embedded.ready)) && (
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
            disabled={saving || !teamId || !here}
            onClick={() => (embedded ? setRemoving(true) : void save())}
          >
            {embedded ? t('Remove') : t('Connect Mexerica AI')}
          </Button>
        )}
        {primary && other && !replacing && (
          <ConnectionPicker external={external} select={setExternal} />
        )}
        {link && selected !== 'mexerica' && !replacing && (
          <ConnectedCard
            name={name}
            host={selected === 'other' && saved ? hostOf(saved.baseUrl) : undefined}
            bots={bots}
            onReplace={() => setReplacing(true)}
            onRemove={() => setRemoving(true)}
          />
        )}
        {asksKey && (
          <>
            {selected === 'other' && (
              <>
                <Field
                  label={t('Address')}
                  hint={
                    url.trim()
                      ? urlProblem(url, true)
                      : t('The address of the AI’s API, as its documentation shows it.')
                  }
                >
                  <input
                    type="url"
                    spellCheck={false}
                    value={url}
                    placeholder="https://"
                    onChange={(event) => change({ ...cards, url: event.target.value })}
                    className={clsx(inputClasses, 'font-mono')}
                  />
                </Field>
                <Field
                  label={t('Model (optional)')}
                  hint={t('Leave it empty to use the models the AI lists.')}
                >
                  <input
                    spellCheck={false}
                    value={model}
                    onChange={(event) => change({ ...cards, model: event.target.value.trim() })}
                    className={clsx(inputClasses, 'font-mono')}
                  />
                </Field>
              </>
            )}
            <Field label={t('API key')}>
              <input
                type="password"
                autoComplete="off"
                spellCheck={false}
                autoFocus
                value={key}
                onChange={(event) => {
                  setKey(event.target.value)
                  setStatus({ kind: 'idle' })
                  setValue(undefined)
                }}
                className={clsx(inputClasses, 'font-mono')}
              />
            </Field>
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
            <StatusLine status={status} name={name} other={selected === 'other'} />
            {link && bots.length > 0 && (
              <p className="text-xs text-secondary">
                {t('These Bots switch to the new key when you save: {bots}', {
                  bots: bots.join(', '),
                })}
              </p>
            )}
            <div className="flex justify-end gap-2">
              {replacing && (
                <Button size="sm" variant="ghost" type="button" onClick={() => setReplacing(false)}>
                  {t('Cancel')}
                </Button>
              )}
              <Button
                size="sm"
                type="button"
                disabled={
                  !value ||
                  saving ||
                  !here ||
                  !teamId ||
                  (!link && (offer.isLoading || offer.isError))
                }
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

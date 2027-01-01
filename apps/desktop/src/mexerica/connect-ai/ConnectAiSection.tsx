// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { RUNTIME_INSTANCES_CHANGED } from '../../hooks/useRuntimeInstances'
import { useThisComputer } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { PageCrumbs } from '../shell/PageCrumbs'
import { hasComputer } from '../computer/here'
import { cardActions } from '../engine/cardActions'
import { useEngineCapability } from '../engine/useEngineEnabled'
import { useEngineOffer } from '../engine/useEngineOffer'

import { AddConnection } from './AddConnection'
import { cardName, cardTitle } from './cardName'
import { CONNECT_AI_PROVIDERS } from './catalog'
import { dropDraft, EMPTY, keepDraft, leftDraft } from './connectAiDraft'
import { ConnectionDetail } from './ConnectAiParts'
import { pageOf } from './connectAiView'
import { ConnectionList } from './ConnectionList'
import { KeysOff, Unavailable } from './ConnectNotices'
import { useMexericaAiModels } from './mexerica-ai-offer'
import { takeConnectionOpening } from './openConnection'
import { PiConnectionPage } from './PiConnectionViews'
import { PlanSetupPage } from './PlanSetupPage'
import { ProviderPage } from './ProviderPage'
import { RemoveAiConnection } from './RemoveAiConnection'
import { useCardProfiles } from './useCardProfiles'
import { useConnectionRows } from './useConnectionRows'
import { usePiConnections } from './usePiConnections'
import { KeyForm } from './KeyForm'
import { useConnectionChecks } from './verifyKey'

import type { CardId, CardsDraft } from './connectAiDraft'
import type { ConnectAiProps, View } from './connectAiView'
import type { LocalEngine } from '../engine/contract'

export function ConnectAiSection(props: ConnectAiProps) {
  const user = useCurrentUser()

  return <Cards key={user?.id} {...props} />
}

function Cards({ teamId, bare = false, onConnected, showPlans = hasComputer() }: ConnectAiProps) {
  const here = useThisComputer()
  const offer = useEngineOffer()
  const { profiles, confirmed, pending, eligibility } = useCardProfiles(teamId, offer.data, here)
  const { available: enabled, checking } = useEngineCapability()
  const pi = usePiConnections()
  const managedOffer = useMexericaAiModels(enabled)
  const models = managedOffer.data ?? []
  const [cards, setCards] = useState<CardsDraft>(leftDraft)
  const [view, setView] = useState<View>(
    () => takeConnectionOpening() ?? (leftDraft().selected ? 'connect' : 'list'),
  )
  const [managedChoice, setManagedChoice] = useState('')
  const [key, setKey] = useState('')
  const [replacing, setReplacing] = useState(false)
  const [useSaved, setUseSaved] = useState(true)
  const [saving, setSaving] = useState(false)
  const [removeId, setRemoveId] = useState<string>()
  const { selected, url, model } = cards
  const { page, detail } = pageOf(view, profiles, enabled)
  const managedModel = managedChoice || models[0] || ''
  const entry = CONNECT_AI_PROVIDERS.find((provider) => provider.id === selected)
  const managed = profiles.find((row) => row.card === 'mexerica')
  const legacy = offer.data?.legacy?.filter((row) => row.card === selected) ?? []
  const savedKey = page === 'connect' && selected !== 'mexerica' ? legacy[0] : undefined
  const embedded = page === 'detail' && replacing && detail?.kind === 'card' ? detail : undefined
  const removing = profiles.find((row) => row.instanceId === removeId)
  const name = embedded?.label ?? cardTitle(selected, url)
  const asksKey =
    Boolean(embedded) ||
    (page === 'connect' && selected !== null && selected !== 'mexerica' && !(savedKey && useSaved))

  // A new key goes to this computer's own agent; without one, to the engine inside the app.
  const toPi = Boolean(pi.runtimeId) && page === 'connect' && selected !== 'mexerica'
  const checks = useConnectionChecks(entry, url, key.trim(), model, enabled && asksKey, toPi)
  const value = checks.value
  const change = (next: CardsDraft) => {
    setCards(next)
    keepDraft(next)
  }

  const closeEditor = () => {
    setKey('')
    setReplacing(false)
  }

  const go = (next: View) => {
    if (saving) return
    closeEditor()
    if (next === 'list' || next === 'add') {
      dropDraft()
      setCards(EMPTY)
    }
    setView(next)
  }

  const openDetail = (profile: LocalEngine['profiles'][number]) => {
    if (saving) return
    closeEditor()
    dropDraft()
    setCards({ ...EMPTY, selected: profile.card })
    setView({ detail: profile.instanceId })
  }

  const { rows, quotas, inventory } = useConnectionRows({
    teamId,
    here,
    profiles: enabled ? profiles : [],
    eligibility,
    subscriptions: showPlans,
    pi,
    open: openDetail,
  })

  const pick = (id: CardId) => {
    if (saving) return
    if (id === 'mexerica' && managed) return openDetail(managed)
    closeEditor()
    checks.setCustom('openai-chat')
    setManagedChoice('')
    setUseSaved(true)
    change({ ...EMPTY, selected: id })
    setView('connect')
  }

  const replace = (profile: LocalEngine['profiles'][number]) => {
    setKey('')
    setReplacing(true)
    checks.setCustom(profile.protocol ?? 'openai-chat')
    setCards({ selected: profile.card, url: '', model: profile.model })
  }

  const done = () => {
    closeEditor()
    dropDraft()
    window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
    if (page === 'connect') {
      setCards(EMPTY)
      setView('list')
    }
  }

  const { save, remove, rename, adopt } = cardActions({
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

  const savePi = async () => {
    if (!here || !teamId || !selected || !value) return
    setSaving(true)
    const label = selected === 'other' ? name : cardName(selected)
    const runtimeId = await pi.connect({ card: selected, label, value })

    setSaving(false)
    if (!runtimeId) return
    onConnected?.(runtimeId)
    done()
  }

  const crumbs = (trail: { label: string; go?: () => void }[]) => (
    <PageCrumbs home={t('Connect your AI')} trail={trail} onHome={() => go('list')} />
  )
  const Title = bare ? 'h2' : 'h1'

  const keyForm = asksKey && enabled && (
    <KeyForm
      {...{ cards, saving, setKey, entry, checks, name, model, embedded, teamId }}
      apiKey={key}
      change={embedded ? setCards : change}
      canSave={Boolean(value && here && teamId && (toPi || offer.data))}
      onCancel={() => (embedded ? closeEditor() : go('add'))}
      onSave={() => void (toPi ? savePi() : save())}
    />
  )

  const unavailable = <Unavailable failed={offer.isError} linux={offer.unsupportedLinux} />
  const keysOff = <KeysOff enabled={enabled} checking={checking} />

  const body = () => {
    if (page === 'add')
      return (
        <>
          {crumbs([{ label: t('Add connection') }])}
          <AddConnection
            bare={bare}
            notice={keysOff}
            saved={[...profiles, ...pi.connections].map((item) => item.card)}
            legacy={offer.data?.legacy?.map((item) => item.card) ?? []}
            offered={models.length > 0 || Boolean(managed)}
            off={offer.data?.cardsOff}
            keys={enabled}
            teamId={teamId}
            showPlans={showPlans}
            onPick={pick}
            onPlan={(plan) => setView({ plan })}
          />
        </>
      )

    if (page === 'connect' && selected)
      return (
        <>
          {crumbs([
            { label: t('Add connection'), go: () => go('add') },
            { label: cardName(selected) },
          ])}
          <ProviderPage
            {...{ selected, name, saving, models, managedModel, savedKey, useSaved }}
            inFile={toPi}
            gateway={entry?.gateway === true}
            heading={Title}
            ready={Boolean(here && teamId && offer.data)}
            managed={offer.data ? 'offered' : 'hidden'}
            notice={unavailable}
            keyForm={keyForm}
            chooseManaged={setManagedChoice}
            onUseSaved={(next) => {
              setKey('')
              setUseSaved(next)
            }}
            onCancel={() => go('add')}
            onAdopt={(instanceId) => void adopt(instanceId)}
            onManaged={() => void save().then(() => managedOffer.refetch())}
          />
        </>
      )

    if (page === 'plan' && typeof view === 'object' && 'plan' in view)
      return (
        <PlanSetupPage
          opening={view.plan}
          heading={Title}
          onAdd={() => go('add')}
          onDone={() => go('list')}
        />
      )

    if (page === 'pi' && typeof view === 'object' && 'pi' in view)
      return (
        <PiConnectionPage
          {...pi}
          id={view.pi}
          teamId={teamId}
          heading={Title}
          onLeave={() => go('list')}
        />
      )

    if (page === 'detail' && detail)
      return (
        <>
          {crumbs([{ label: detail.label }])}
          <ConnectionDetail
            profile={detail}
            teamId={teamId}
            heading={Title}
            ready={confirmed.includes(detail) || (pending && detail.ready)}
            canChooseModels={offer.data?.canChooseModels === true}
            disabled={saving || Boolean(embedded)}
            keyForm={embedded ? keyForm : undefined}
            onRename={(label) => rename(detail.instanceId, label)}
            onReplace={() => replace(detail)}
            onRemove={() => setRemoveId(detail.instanceId)}
          />
        </>
      )

    return (
      <ConnectionList
        {...{ rows, quotas, inventory, teamId, saving, bare, pi }}
        canAdd={enabled || showPlans}
        empty={!rows.length && !offer.isLoading}
        notice={
          <>
            {keysOff}
            {unavailable}
          </>
        }
        onAdd={() => go('add')}
        onPi={(id) => go({ pi: id })}
      />
    )
  }

  return (
    <div>
      {body()}
      <RemoveAiConnection
        profile={removing}
        teamId={teamId}
        onRemove={remove}
        onClose={() => setRemoveId(undefined)}
      />
    </div>
  )
}

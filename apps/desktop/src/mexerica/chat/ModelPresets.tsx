import { Input } from '@base-ui/react/input'
import { ArrowLeft, Bookmark, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { useRuntimeModelConfig } from '../../components/agent/panel/useRuntimeModelConfig'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'

import { available, currentPreset, presetKey } from './presetChoices'
import { summary } from './presetSummary'
import { useSavedPresets } from './useSavedPresets'
import { presetPreference } from './presetPreference'

import type { ModelControl } from '../../components/agent/panel/ModelSelector'
import type { ModelPreset } from './presetChoices'
import type { ReactNode } from 'react'

type Props = { control: ModelControl; storageKey: string; blocked: boolean }
const empty = {}
function focusName(element: HTMLInputElement | null) {
  element?.select()
}
function SavedSettings({ control, storageKey, blocked }: Props) {
  const [selected, setSelected] = useState<string>()
  const [editing, setEditing] = useState<string>()
  const [name, setName] = useState('')
  const [removing, setRemoving] = useState(false)
  const [working, setWorking] = useState(false)
  const { list, save, retry } = useSavedPresets(storageKey, reset)
  const entry = list?.find((row) => row.name === selected)
  const state = control.data
  const current = state && currentPreset(state)
  const switching = entry && entry.pick.model !== current?.model
  // Asking about another model must not change the conversation. Its effort options can differ.
  const preview = useRuntimeModelConfig(
    control.teamId,
    switching ? control.runtimeId : undefined,
    entry?.pick ?? empty,
    () => {},
  )
  const waiting = switching && (preview.loading || preview.saving)
  const target = switching ? preview.data : state
  const canApply =
    entry &&
    state &&
    target &&
    !waiting &&
    state.options.some(
      (o) => o.kind === 'model' && o.options.some((c) => c.value === entry.pick.model),
    ) &&
    available(entry.pick, target)
  const locked =
    blocked ||
    working ||
    !!control.error ||
    !!control.queued ||
    !!control.streaming ||
    state?.status === 'busy'

  function reset() {
    setEditing(undefined)
    setName('')
    setRemoving(false)
  }

  async function apply() {
    if (!canApply || !entry || locked || !control.selectPreset) return
    const message = t('Check the model settings. Some choices could not be applied.')
    setWorking(true)
    try {
      if (await control.selectPreset(entry.pick)) control.setOpen(false)
      else toast.error(message)
    } catch (error) {
      toast.apiError(message, error, { fallback: t('Try again.') })
    } finally {
      setWorking(false)
    }
  }

  if (!list)
    return (
      <Button variant="secondary" onClick={retry}>
        {t('Try again')}
      </Button>
    )
  const items = list
  const submit = () => {
    const label = name.trim()
    if (!label || locked) return
    if (
      items.some((row) => row.name !== editing && row.name.toLowerCase() === label.toLowerCase())
    ) {
      toast.error(t('This name is already in use.'))
      return
    }
    if (editing) {
      if (!entry || editing !== entry.name) return
      if (save(items.map((row) => (row === entry ? { ...entry, name: label } : row))))
        setSelected(label)
    } else if (current && save([...items, { name: label, pick: current }])) setSelected(label)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-3 pb-3 text-[13px] text-main">
      {editing === undefined && (
        <>
          <div className="text-xs text-secondary">
            {t('Current')} · {current && state ? summary(state, current) : t('Unavailable')}
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={locked || !current}
            onClick={() => {
              reset()
              setEditing('')
            }}
          >
            {t('Save current settings')}
          </Button>
        </>
      )}
      {editing !== undefined && (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            ref={focusName}
            className={fieldClass + ' h-8'}
            aria-label={t('Name')}
            placeholder={t('Name')}
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
              event.preventDefault()
              event.stopPropagation()
              submit()
            }}
          />
          <Button
            size="sm"
            disabled={!name.trim() || locked || (!editing && !current)}
            onClick={submit}
          >
            {t('Save')}
          </Button>
          <Button size="sm" variant="ghost" onClick={reset}>
            {t('Cancel')}
          </Button>
        </div>
      )}
      {editing === undefined && items.length > 0 && (
        <div className="flex flex-col gap-1">
          {items.map((row) => (
            <Button
              key={row.name}
              size="sm"
              variant="ghost"
              disabled={working}
              className="min-w-0 justify-start aria-pressed:bg-state-selected aria-pressed:text-main"
              aria-pressed={entry === row}
              onClick={() => {
                reset()
                setSelected(row.name)
              }}
            >
              <Bookmark aria-hidden className="size-4 shrink-0 text-action-primary" />
              <span className="truncate">{row.name}</span>
            </Button>
          ))}
        </div>
      )}
      {editing === undefined && entry && (
        <div className="flex flex-col gap-2">
          <div role="status" className="break-words text-xs text-secondary">
            {waiting
              ? t('Getting model settings…')
              : canApply && target
                ? summary(target, entry.pick)
                : t('Not available')}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {removing ? (
              <>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => {
                    if (save(items.filter((row) => row !== entry))) setSelected(undefined)
                  }}
                >
                  {t('Delete')}
                </Button>
                <Button variant="ghost" size="sm" onClick={reset}>
                  {t('Cancel')}
                </Button>
              </>
            ) : (
              <>
                <Button size="sm" disabled={locked || !canApply} onClick={() => void apply()}>
                  {working ? t('Saving…') : t('Apply')}
                </Button>
                {switching && preview.error && (
                  <Button size="sm" variant="secondary" onClick={preview.refresh}>
                    {t('Retry')}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={working}
                  aria-label={t('Rename {name}', { name: entry.name })}
                  onClick={() => {
                    setEditing(entry.name)
                    setName(entry.name)
                  }}
                >
                  <Pencil aria-hidden className="size-4" />
                  {t('Rename')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={working}
                  aria-label={t('Delete {name}', { name: entry.name })}
                  onClick={() => setRemoving(true)}
                >
                  <Trash2 aria-hidden className="size-4" />
                  {t('Delete')}
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/** A separate view saves the applied settings, never a draft under comparison. */
export function ModelPresets({
  control,
  blocked,
  children,
}: {
  control?: ModelControl
  blocked: boolean
  children: ReactNode
}) {
  const user = useCurrentUser()
  const enabled = presetPreference.use()
  const [shown, setShown] = useState(false)
  if (!enabled || !control?.selectPreset || !control.teamId || !control.runtimeId || !user?.id)
    return <>{children}</>
  const storageKey = presetKey(user.id, control.teamId, control.runtimeId)

  return (
    <>
      {!shown && children}
      <div className="flex shrink-0 p-1">
        <Button size="sm" variant="ghost" aria-expanded={shown} onClick={() => setShown(!shown)}>
          {shown ? (
            <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          ) : (
            <Bookmark aria-hidden className="size-4 text-action-primary" />
          )}
          {shown ? t('Back') : t('Saved model settings')}
        </Button>
      </div>
      {shown && <SavedSettings key={storageKey} {...{ control, storageKey, blocked }} />}
    </>
  )
}

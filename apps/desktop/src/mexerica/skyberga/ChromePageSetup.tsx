import { useEffect, useId, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { chromePageCopy } from '../../../shared/mexerica/skyberga-chrome-copy'
import { MexeriquinhaImage } from '../MexeriquinhaImage'
import { SettingsRow } from '../voice/SettingsCard'

import { skyLanguage } from './copy'

import './chrome-page-setup.css'

import type {
  ChromePagePermission,
  ChromePageScope,
  ChromePageSettingsBridge,
} from '../../../shared/mexerica/skyberga-chrome-permission'

type Props = {
  open: boolean
  initial?: ChromePageScope
  onDismiss: () => void
  onContinue: (scope: ChromePageScope) => Promise<boolean>
}

export function ChromePageSetup({ open, initial = 'selected', onDismiss, onContinue }: Props) {
  const [scope, setScope] = useState<ChromePageScope>(initial)
  const [allow, setAllow] = useState(true)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  const help = useId()
  const copy = chromePageCopy(skyLanguage())

  async function proceed() {
    if (!allow || pending) return
    setPending(true)
    setError(false)
    const opened = await onContinue(scope).catch(() => false)

    setPending(false)
    if (opened) onDismiss()
    else setError(true)
  }

  return (
    <Modal
      open={open}
      title={copy.title}
      width={480}
      headerInset="wide"
      headerDivider
      description={copy.intro}
      headerLeading={
        <MexeriquinhaImage art="berga" state="livre" size={32} className="size-8 object-contain" />
      }
      onClose={pending ? undefined : onDismiss}
      footer={
        <div
          className="flex justify-end gap-2 border-t border-line-control px-5 py-3"
          dir={copy.dir}
        >
          <Button variant="secondary" disabled={pending} onClick={onDismiss}>
            {copy.later}
          </Button>
          <Button disabled={!allow || pending} onClick={() => void proceed()}>
            {copy.continue}
          </Button>
        </div>
      }
    >
      <div data-skyberga-chrome-setup="" className="space-y-4 px-5 py-4 text-[13px]" dir={copy.dir}>
        <div className="flex items-center gap-3">
          <Switch checked={allow} label={copy.allow} onChange={setAllow} />
          <span className="font-semibold text-main">{copy.allow}</span>
        </div>
        <p id={help} className="text-secondary">
          {copy.help}
        </p>
        {allow && (
          <fieldset className="space-y-1" aria-describedby={help} disabled={pending}>
            <legend className="mb-2 font-semibold text-main">{copy.scope}</legend>
            {(['selected', 'all'] as const).map((choice) => (
              <label
                key={choice}
                className="flex items-center gap-2 rounded-md px-2.5 py-2 text-main has-[:checked]:bg-surface-hover"
              >
                <input
                  type="radio"
                  name={`${help}-sites`}
                  checked={scope === choice}
                  onChange={() => setScope(choice)}
                />
                {copy[choice]}
              </label>
            ))}
          </fieldset>
        )}
        <p className="border-t border-line-control pt-3 text-[12px] text-secondary">
          {copy.private}
        </p>
        {error && (
          <p role="alert" className="text-status-danger">
            {copy.failed}
          </p>
        )}
      </div>
    </Modal>
  )
}

export function ChromePageSettings({
  chrome,
  disabled,
}: {
  chrome: ChromePageSettingsBridge
  disabled: boolean
}) {
  const [permission, setPermission] = useState<ChromePagePermission | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const copy = chromePageCopy(skyLanguage())

  useEffect(() => {
    let current = true
    let request = 0
    const refresh = async () => {
      const id = ++request
      const result = await chrome.state().catch(() => null)

      if (current && id === request) setPermission(result)
    }
    const unsubscribe = chrome.subscribe(() => void refresh())

    void refresh()

    return () => {
      current = false
      unsubscribe()
    }
  }, [chrome])

  if (!permission?.available) return null

  async function toggle(checked: boolean) {
    if (checked) {
      setOpen(true)

      return
    }
    setBusy(true)
    setFailed(false)
    const next = await chrome.disable().catch(() => null)

    setBusy(false)
    if (next) setPermission(next)
    setFailed(next === null)
  }

  return (
    <>
      <SettingsRow
        label={copy.allow}
        description={copy.help}
        control={
          <Switch
            checked={permission.enabled}
            disabled={busy || (disabled && !permission.enabled)}
            label={copy.allow}
            onChange={(checked) => void toggle(checked)}
          />
        }
      >
        {failed && (
          <p role="alert" className="text-status-danger">
            {copy.failed}
          </p>
        )}
      </SettingsRow>
      {open && (
        <ChromePageSetup
          open
          initial={permission.scope}
          onDismiss={() => setOpen(false)}
          onContinue={chrome.begin}
        />
      )}
    </>
  )
}

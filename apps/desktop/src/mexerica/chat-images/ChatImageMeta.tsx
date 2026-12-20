import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { Field } from '../connect-ai/ConnectAiParts'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { chatImageMetaState } from './chatImageDirect'

import type { ChatImageMetaState } from './chatImageDirect'

const PAYER_LIMIT = 80

function metaText(state: ChatImageMetaState): string {
  if (state.status === 'ready')
    return state.payerLabel
      ? t('Meta Image 2 connected · paid by {payer}', { payer: state.payerLabel })
      : t('Meta Image 2 connected')
  if (state.status === 'invalid') return t('The saved Meta Image 2 key no longer works.')
  if (state.status === 'outdated')
    return t('The Meta Image 2 connection changed. Connect it again.')

  return t('Meta Image 2 is not connected.')
}

function failureText(state: ChatImageMetaState): string {
  if (state.status === 'invalid') return t('Meta refused this key. Check it and try again.')
  if (state.status === 'outdated')
    return t('The Meta Image 2 connection changed. Review it and try again.')
  if (state.status === 'unavailable') return t('Meta Image 2 is not available right now.')

  return t('Could not save the Meta Image 2 connection.')
}

/** The image-only Meta connection on the images home: its state, connect and remove. */
export function ChatImageMetaRow({
  teamId,
  state,
  onConnect,
  onChanged,
}: {
  teamId: string
  state: ChatImageMetaState
  onConnect: () => void
  onChanged: () => Promise<void>
}) {
  const [asking, ask] = useState(false)

  if (state.status === 'unavailable') return null
  const connected = state.status !== 'missing'

  async function revoke() {
    const api = window.api
    const { revision } = state

    if (typeof api.imageStudioMetaRevoke !== 'function' || !revision) return
    const next = chatImageMetaState(
      await api.imageStudioMetaRevoke(teamId, { revision }).catch(() => null),
    )

    if (next.status !== 'missing') toast.error(t('Could not remove the Meta Image 2 connection.'))
    await onChanged()
  }

  return (
    <div className="flex items-center gap-3 rounded-lg border border-line-control px-3 py-2">
      <p
        role="status"
        className={`min-w-0 flex-1 text-[12.5px] leading-5 ${
          state.status === 'invalid' || state.status === 'outdated'
            ? 'text-warning'
            : 'text-secondary'
        }`}
      >
        {metaText(state)}
      </p>
      {state.status !== 'ready' && (
        <Button variant="secondary" size="xs" onClick={onConnect}>
          {connected ? t('Connect again') : t('Connect Meta Image 2')}
        </Button>
      )}
      {connected && (
        <Button variant="ghost" size="xs" onClick={() => ask(true)}>
          {t('Remove')}
        </Button>
      )}
      <ConfirmDialog
        open={asking}
        destructive
        title={t('Remove the Meta Image 2 connection?')}
        description={t('The key is deleted from this computer. Images you already made stay here.')}
        confirmLabel={t('Remove')}
        onConfirm={revoke}
        onClose={() => ask(false)}
      />
    </div>
  )
}

/** Save the person's own Meta API key, kept only in this computer's secure storage. */
export function ChatImageMetaForm({
  teamId,
  state,
  onBack,
  onChanged,
}: {
  teamId: string
  state: ChatImageMetaState
  onBack: () => void
  onChanged: () => Promise<void>
}) {
  const [apiKey, setApiKey] = useState('')
  const [payerLabel, setPayerLabel] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const { revision } = state
  const ready =
    apiKey.trim() !== '' && payerLabel.trim() !== '' && confirmed && !saving && Boolean(revision)

  async function connect() {
    const api = window.api

    if (!ready || !revision || typeof api.imageStudioMetaConnect !== 'function') return
    setSaving(true)
    setError('')
    const next = chatImageMetaState(
      await api
        .imageStudioMetaConnect(teamId, {
          revision,
          apiKey: apiKey.trim(),
          payerLabel: payerLabel.trim(),
          confirmedOwnAccount: true,
        })
        .catch(() => null),
    )

    setSaving(false)
    setApiKey('')
    if (next.status === 'ready') {
      await onChanged()
      onBack()

      return
    }
    setError(failureText(next))
    if (next.status === 'outdated') await onChanged()
  }

  return (
    <>
      <ModalBody className="space-y-4">
        <p className="text-[12.5px] leading-5 text-secondary">
          {t(
            'Meta Image 2 only creates and edits images in this window. It is not used for voice or conversations.',
          )}
        </p>
        <Field label={t('Meta API key')}>
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            className={`${fieldClass} h-9`}
            value={apiKey}
            disabled={saving}
            onChange={(event) => setApiKey(event.target.value)}
          />
        </Field>
        <Field
          label={t('Paying account')}
          hint={t('A name you recognize, shown before each charge.')}
        >
          <input
            className={`${fieldClass} h-9`}
            value={payerLabel}
            maxLength={PAYER_LIMIT}
            disabled={saving}
            placeholder={t('For example: Studio Meta account')}
            onChange={(event) => setPayerLabel(event.target.value)}
          />
        </Field>
        <label className="flex items-start gap-2 text-[12.5px] leading-5 text-main">
          <Checkbox
            className="mt-0.5"
            checked={confirmed}
            disabled={saving}
            aria-label={t('I am authorized to use this key')}
            onCheckedChange={(value) => setConfirmed(value)}
          />
          <span>
            <span className="block font-medium">{t('I am authorized to use this key')}</span>
            <span className="text-secondary">
              {t(
                'This key is mine to use and belongs to the Meta API account that pays for these images. It is not a Voice or Muse Code key.',
              )}
            </span>
          </span>
        </label>
        <p className="text-[12px] text-tertiary">
          {t(
            'The key is kept only in this computer’s secure storage. You can remove it at any time.',
          )}
        </p>
        {error && (
          <p role="alert" className="text-[12.5px] text-warning">
            {error}
          </p>
        )}
      </ModalBody>
      <ModalFooter
        status={
          saving && (
            <span role="status" className="flex items-center gap-2">
              <LoaderCircle aria-hidden className="size-3.5 motion-safe:animate-spin" />
              {t('Checking…')}
            </span>
          )
        }
      >
        <Button variant="ghost" size="sm" disabled={saving} onClick={onBack}>
          {t('Back')}
        </Button>
        <Button size="sm" disabled={!ready} onClick={() => void connect()}>
          {t('Connect')}
        </Button>
      </ModalFooter>
    </>
  )
}

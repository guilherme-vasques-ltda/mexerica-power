import { useId, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { invalidReplyInstructions } from './replies'

import type {
  ReplyModel,
  ReplyPreferences,
  ReplySwitch,
} from '../../../shared/mexerica/reply-suggestions'

const MAX_PROMPT = 2000
const modelKey = (selection: ReplyPreferences['selection']) =>
  selection ? JSON.stringify([selection.runtimeId, selection.model]) : 'automatic'

type Settings = {
  saved: ReplyPreferences
  models: ReplyModel[]
  decisionModels?: ReplyModel[]
  saving: boolean
  onSave: (preferences: ReplyPreferences) => Promise<ReplySwitch>
}

function ModelPicker({
  saved,
  models,
  saving,
  onSave,
  check = false,
}: Settings & { check?: boolean }) {
  const id = useId()
  const [pending, setPending] = useState<ReplyModel>()
  const { selection, decision } = saved
  const textTitle = decision ? t('Text model') : t('Model')
  const title = check ? t('Decision model') : textTitle
  const checkValue = decision?.mode === 'model' ? modelKey(decision) : (decision?.mode ?? 'off')
  const selected = check ? checkValue : modelKey(selection)
  const options = [
    ...(check ? [{ value: 'off', label: t('No separate check') }] : []),
    {
      value: check ? 'chat' : modelKey(null),
      label: decision ? t('Same as chat') : t('Automatic'),
    },
    ...models.map((model) => ({ value: modelKey(model), label: model.label })),
  ]

  async function save(value: string, choice?: ReplyModel) {
    if (saving || value === selected) return
    const pick = choice ? { runtimeId: choice.runtimeId, model: choice.model } : null
    const update: ReplyPreferences = { ...saved }

    if (!check) update.selection = pick
    else if (pick) update.decision = { mode: 'model', ...pick }
    else update.decision = { mode: value === 'chat' ? 'chat' : 'off' }
    await onSave(update).catch(() => null)
  }

  function choose(value: string) {
    if (saving || selected === value || !options.some((option) => option.value === value)) return
    const choice = models.find((model) => modelKey(model) === value)

    if (decision && choice) setPending(choice)
    else void save(value, choice)
  }

  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-[13px] text-main">
        {title}
      </label>
      <AppSelect
        id={id}
        ariaLabel={title}
        value={selected}
        placeholder={t('Selected model unavailable')}
        options={options}
        onValueChange={choose}
        disabled={saving || (!check && !models.length && !selection)}
        contentClassName="max-w-[var(--anchor-width)]"
      />
      {pending && decision && (
        <ConfirmDialog
          open
          title={title}
          icon={null}
          description={
            <>
              <bdi className="mb-2 block break-words font-medium text-main">{pending.label}</bdi>
              {t('Share recent messages with this connection? This counts toward your usage.')}
            </>
          }
          confirmLabel={t('Save')}
          onClose={() => {
            setPending(undefined)
            requestAnimationFrame(() => document.getElementById(id)?.focus({ preventScroll: true }))
          }}
          onConfirm={() => {
            const key = modelKey(pending)

            if (models.some((model) => modelKey(model) === key && model.label === pending.label))
              return save(key, pending)
          }}
        />
      )}
    </div>
  )
}

/** Model and style changes never send a pending instruction draft. */
export function ReplySettings({ saved, models, decisionModels = [], saving, onSave }: Settings) {
  const [draft, setDraft] = useState<string>()
  const [invalid, setInvalid] = useState(false)
  const { decision, personalize } = saved
  const prompt = draft ?? saved.prompt
  const instructionsId = useId()
  const hintId = useId()
  const checks = new Map([...decisionModels, ...models].map((model) => [modelKey(model), model]))
  const dirty = prompt !== saved.prompt

  function edit(value?: string) {
    setDraft(value === saved.prompt ? undefined : value)
    setInvalid(false)
  }

  async function saveInstructions() {
    if (!dirty || saving || invalid) return
    try {
      await onSave({ ...saved, prompt: prompt.trim() })
      edit()
      toast.success(t('Saved'))
    } catch (error) {
      if (invalidReplyInstructions(error)) setInvalid(true)
    }
  }

  return (
    <div className="mt-4 grid min-w-0 gap-3">
      <ModelPicker saved={saved} models={models} saving={saving} onSave={onSave} />
      {decision && (
        <>
          <ModelPicker
            check
            saved={saved}
            models={[...checks.values()]}
            saving={saving}
            onSave={onSave}
          />
          <p className="text-xs text-tertiary">
            {t(
              'If the text model fails, the chat model takes over. A separate check adds a call and can skip the suggestion.',
            )}
          </p>
        </>
      )}
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-[13px] text-main">{t('Match my writing style')}</p>
          <p className="mt-1 text-xs text-tertiary">
            {t(
              'Use writing patterns from my other private Bot chats in this team without sharing their text.',
            )}
          </p>
        </div>
        <Switch
          checked={personalize}
          saving={saving}
          label={t('Match my writing style')}
          onChange={(next) => void onSave({ ...saved, personalize: next }).catch(() => null)}
        />
      </div>
      <div>
        <label htmlFor={instructionsId} className="mb-1 block text-[13px] text-main">
          {t('Instructions')}
        </label>
        <textarea
          id={instructionsId}
          aria-describedby={hintId}
          aria-invalid={invalid || undefined}
          dir="auto"
          className={`${fieldClass} block resize-y py-2`}
          rows={3}
          maxLength={MAX_PROMPT}
          disabled={saving}
          value={prompt}
          onChange={(event) => edit(event.target.value)}
        />
        <div className="mt-1 flex justify-between gap-2 text-xs text-tertiary">
          <span id={hintId}>
            {invalid ? (
              <span role="alert" className="text-error">
                {t('Remove passwords, keys and email addresses from your instructions.')}
              </span>
            ) : (
              t('Leave blank to use the default instructions.')
            )}
          </span>
          <span dir="ltr" className="shrink-0 tabular-nums">
            {prompt.length} / {MAX_PROMPT}
          </span>
        </div>
      </div>
      {dirty && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" size="sm" disabled={saving} onClick={() => edit()}>
            {t('Cancel')}
          </Button>
          <Button size="sm" disabled={saving || invalid} onClick={() => void saveInstructions()}>
            {saving ? t('Saving…') : t('Save')}
          </Button>
        </div>
      )}
    </div>
  )
}

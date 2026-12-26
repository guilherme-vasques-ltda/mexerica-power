import { useId, useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type {
  ReplyModel,
  ReplyPreferences,
  ReplySwitch,
} from '../../../shared/mexerica/reply-suggestions'

const MAX_PROMPT = 2000
const modelKey = (selection: ReplyPreferences['selection']) =>
  selection ? JSON.stringify([selection.runtimeId, selection.model]) : 'automatic'

/** Only override the edited fields when another device changes the settings. */
export function ReplySettings({
  saved,
  models,
  saving,
  onSave,
}: {
  saved: ReplyPreferences
  models: ReplyModel[]
  saving: boolean
  onSave: (preferences: ReplyPreferences) => Promise<ReplySwitch>
}) {
  const [edits, setEdits] = useState<Partial<ReplyPreferences>>({})
  const { selection, personalize, prompt } = { ...saved, ...edits }
  const modelId = useId()
  const instructionsId = useId()
  const hintId = useId()
  const selected = modelKey(selection)
  const options = [
    { value: modelKey(null), label: t('Automatic') },
    ...models.map((model) => ({ value: modelKey(model), label: model.label })),
  ]
  const unavailable = !options.some((option) => option.value === selected)
  const dirty =
    selected !== modelKey(saved.selection) ||
    personalize !== saved.personalize ||
    prompt !== saved.prompt

  function choose(value: string) {
    const choice = models.find((model) => modelKey(model) === value)

    if (!choice && value !== modelKey(null)) return
    setEdits({
      ...edits,
      selection: choice ? { runtimeId: choice.runtimeId, model: choice.model } : null,
    })
  }

  async function save() {
    if (!dirty || saving || unavailable) return
    const result = await onSave({ selection, personalize, prompt: prompt.trim() }).catch(() => null)

    if (!result) return
    setEdits({})
    toast.success(t('Saved'))
  }

  return (
    <div className="mt-4 grid min-w-0 gap-3">
      <div>
        <label htmlFor={modelId} className="mb-1 block text-[13px] text-main">
          {t('Model')}
        </label>
        <AppSelect
          id={modelId}
          ariaLabel={t('Model')}
          value={selected}
          placeholder={t('Selected model unavailable')}
          options={options}
          onValueChange={choose}
          disabled={saving || (!models.length && !selection)}
          contentClassName="max-w-[var(--anchor-width)]"
        />
      </div>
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
          disabled={saving}
          label={t('Match my writing style')}
          onChange={(next) => setEdits({ ...edits, personalize: next })}
        />
      </div>
      <div>
        <label htmlFor={instructionsId} className="mb-1 block text-[13px] text-main">
          {t('Instructions')}
        </label>
        <textarea
          id={instructionsId}
          aria-describedby={hintId}
          dir="auto"
          className={`${fieldClass} block resize-y py-2`}
          rows={3}
          maxLength={MAX_PROMPT}
          disabled={saving}
          value={prompt}
          onChange={(event) => setEdits({ ...edits, prompt: event.target.value })}
        />
        <div className="mt-1 flex justify-between gap-2 text-xs text-tertiary">
          <span id={hintId}>{t('Leave blank to use the default instructions.')}</span>
          <span dir="ltr" className="shrink-0 tabular-nums">
            {prompt.length} / {MAX_PROMPT}
          </span>
        </div>
      </div>
      {dirty && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" size="sm" disabled={saving} onClick={() => setEdits({})}>
            {t('Cancel')}
          </Button>
          <Button size="sm" disabled={saving || unavailable} onClick={() => void save()}>
            {saving ? t('Saving…') : t('Save')}
          </Button>
        </div>
      )}
    </div>
  )
}

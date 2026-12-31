import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import type { MemoryEffort, PreferenceChange, Preferences } from './contract'

const local = 'local'

function effortLabel(effort: MemoryEffort) {
  const labels: Record<MemoryEffort, string> = {
    default: t('Automatic'),
    low: t('Low'),
    medium: t('Medium'),
    high: t('High'),
  }

  return labels[effort]
}

const providers: Record<string, string> = {
  openrouter: 'OpenRouter',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  'google-ai-studio': 'Google AI Studio',
  deepseek: 'DeepSeek',
}

export function MemoryModelSettings({
  settings,
  pending,
  update,
}: {
  settings: Preferences
  pending: boolean
  update: (change: PreferenceChange) => void
}) {
  const { memoryModels: models, memoryModel: saved } = settings

  if (!models?.length && !saved) return null
  const selected =
    saved === undefined
      ? models?.find((model) => model.recommended)
      : models?.find((model) => model.id === saved?.routeId)
  const provider = selected?.provider ?? local
  const effort = saved?.effort ?? 'low'
  const providerOptions = [...new Set(models?.map((model) => model.provider))]
  const availableModels = models?.filter((model) => model.provider === provider) ?? []

  return (
    <section className="space-y-3 rounded-xl border border-line-control/60 px-4 py-3">
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="size-2 rounded-full bg-line-brand" />
        <h3 className="font-semibold">{t('Memory model')}</h3>
      </div>
      <p className="text-secondary">
        {t(
          'If a personal memory search finds nothing, its phrase goes to this model’s provider to be shortened for one more try. Local turns this off.',
        )}
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <AppSelect
          value={provider}
          disabled={pending}
          ariaLabel={t('Provider')}
          options={[
            { value: local, label: t('Local') },
            ...providerOptions.map((value) => ({ value, label: providers[value] ?? value })),
          ]}
          onValueChange={(value) => {
            const model = models?.find((entry) => entry.provider === value)

            if (value === local) update({ memoryModel: null })
            else if (model)
              update({
                memoryModel: { routeId: model.id, effort: model.recommended ? 'low' : 'default' },
              })
          }}
        />
        <AppSelect
          value={selected?.id ?? ''}
          placeholder={t('Model')}
          disabled={pending || !selected}
          ariaLabel={t('Model')}
          options={availableModels.map((model) => ({
            value: model.id,
            label: model.recommended ? 'Muse Ember 1.1 · ' + t('Recommended') : model.model,
          }))}
          onValueChange={(routeId) => {
            const model = availableModels.find((entry) => entry.id === routeId)

            if (model)
              update({ memoryModel: { routeId, effort: model.recommended ? 'low' : 'default' } })
          }}
        />
        <AppSelect
          value={selected ? effort : ''}
          placeholder={t('Reasoning')}
          disabled={pending || !selected}
          ariaLabel={t('Reasoning')}
          options={selected?.efforts.map((value) => ({ value, label: effortLabel(value) })) ?? []}
          onValueChange={(value) => {
            const choice = selected?.efforts.find((entry) => entry === value)

            if (selected && choice)
              update({ memoryModel: { routeId: selected.id, effort: choice } })
          }}
        />
      </div>
      {saved && !selected && (
        <p role="status" className="text-secondary">
          {t('Unavailable')}
        </p>
      )}
    </section>
  )
}

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { CONNECT_AI_PROVIDERS } from '../connect-ai/catalog'

import type {
  MemoryConnection,
  MemoryEffort,
  MemoryModel,
  PreferenceChange,
  Preferences,
} from './contract'

const local = 'local'
const auto = 'auto'
const muse = 'Muse Ember 1.1'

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
const companyName = (id: string) => CONNECT_AI_PROVIDERS.find((one) => one.id === id)?.name ?? id
const routeLabel = ({ recommended, provider, model }: MemoryModel) =>
  recommended
    ? t('Muse, from Mexerica · no cost to you')
    : `${providers[provider] ?? provider} · ${model}`

/** What helps now and who receives the phrase, in one line. */
function inUse(
  connection: (MemoryConnection & { helper: string }) | undefined,
  route: MemoryModel | undefined,
) {
  if (connection)
    return t('In use: {model}. The phrase goes to {company}, on your account.', {
      model: connection.helper,
      company: companyName(connection.company),
    })
  if (route?.recommended)
    return t(
      'In use: {model}, from Mexerica, at no cost to you. The phrase goes to Google or Microsoft.',
      { model: muse },
    )
  if (route)
    return t('In use: {model}. The phrase goes to {company}.', {
      model: route.model,
      company: providers[route.provider] ?? route.provider,
    })

  return t('In use: Local. The phrase stays on the server.')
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
  const { memoryModels: models = [], memoryConnections: connections = [], memoryModel } = settings

  if (!models.length && !connections.length && !memoryModel) return null
  const pickedRoute = memoryModel && 'routeId' in memoryModel ? memoryModel : undefined
  const pickedOwn = memoryModel && 'runtimeId' in memoryModel ? memoryModel : undefined
  const automatic = memoryModel === undefined
  const own = connections.find((one) =>
    automatic ? one.inUse : one.runtimeId === pickedOwn?.runtimeId,
  )
  const connection = own && { ...own, helper: pickedOwn?.model ?? own.model }
  const route = own
    ? undefined
    : models.find((one) => (automatic ? one.recommended : one.id === pickedRoute?.routeId))
  const missing = Boolean(memoryModel) && !own && !route
  const value = automatic ? auto : (pickedOwn?.runtimeId ?? pickedRoute?.routeId ?? local)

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
      <div className="grid gap-3 sm:grid-cols-2">
        <AppSelect
          value={missing ? '' : value}
          placeholder={t('Unavailable')}
          disabled={pending}
          ariaLabel={t('Provider')}
          options={[
            { value: auto, label: t('Automatic') },
            ...connections.map(({ runtimeId, company, label }) => ({
              value: runtimeId,
              label: `${companyName(company)} · ${label}`,
            })),
            ...models.map((one) => ({ value: one.id, label: routeLabel(one) })),
            { value: local, label: t('Local') },
          ]}
          onValueChange={(next) => {
            const chosen = connections.find((one) => one.runtimeId === next)
            const model = models.find((one) => one.id === next)

            if (next === auto) update({ memoryModel: auto })
            else if (next === local) update({ memoryModel: null })
            else if (chosen)
              update({ memoryModel: { runtimeId: chosen.runtimeId, model: chosen.model } })
            else if (model)
              update({
                memoryModel: { routeId: model.id, effort: model.recommended ? 'low' : 'default' },
              })
          }}
        />
        {own && pickedOwn && (
          <AppSelect
            value={pickedOwn.model}
            disabled={pending}
            ariaLabel={t('Model')}
            options={own.models.map((id) => ({ value: id, label: id }))}
            onValueChange={(model) => update({ memoryModel: { ...pickedOwn, model } })}
          />
        )}
        {route && pickedRoute && (
          <AppSelect
            value={pickedRoute.effort}
            disabled={pending}
            ariaLabel={t('Reasoning')}
            options={route.efforts.map((id) => ({ value: id, label: effortLabel(id) }))}
            onValueChange={(next) => {
              const effort = route.efforts.find((id) => id === next)

              if (effort) update({ memoryModel: { routeId: route.id, effort } })
            }}
          />
        )}
      </div>
      <div role="status" className="space-y-1 text-secondary">
        <p>
          {missing
            ? t('Unavailable')
            : own?.online === false
              ? `${companyName(own.company)} · ${own.label}`
              : inUse(connection, route)}
        </p>
        {own?.online && own.insteadOf && connection?.helper === own.model && (
          <p>
            {t('{model} helps in place of {other}: same company, lower price.', {
              model: own.model,
              other: own.insteadOf,
            })}
          </p>
        )}
        {own?.online === false && (
          <p>
            {t('This connection is offline. Until it is back, searches go on without this help.')}
          </p>
        )}
      </div>
    </section>
  )
}

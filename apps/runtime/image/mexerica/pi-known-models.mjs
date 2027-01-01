// Mexerica: a service lists its models by name, seldom saying which take images or how long a
// conversation each holds; Pi then takes them for text only and 128K. Pi knows the models of the
// services it ships with, so loaded into Pi as an extension, this file gives each connection made
// with a key (pi-connections.mjs) what Pi knows of the same model at the same address.
import { fileURLToPath } from 'node:url'

export const PI_KNOWN_MODELS = fileURLToPath(import.meta.url)

const LEARNED = ['input', 'reasoning', 'thinkingLevelMap', 'contextWindow', 'maxTokens', 'cost']
const keyed = ({ provider }) => provider.startsWith('key-')

const place = ({ baseUrl, id }) => {
  try {
    return `${new URL(baseUrl).host} ${id}`
  } catch {
    return undefined
  }
}

/** The key connections Pi knows more about than the service said, as Pi registers them. */
export function learnedProviders(models) {
  const known = new Map(
    models.filter((model) => !keyed(model)).map((model) => [place(model), model]),
  )
  const providers = new Map()
  for (const model of models.filter(keyed)) {
    const same = known.get(place(model))
    const learned = LEARNED.filter((field) => same?.[field] !== undefined)
    const entry = { ...model, ...Object.fromEntries(learned.map((field) => [field, same[field]])) }
    if (same?.compat) entry.compat = { ...model.compat, ...same.compat }
    const { models: list = [], known: found } = providers.get(model.provider) ?? {}
    providers.set(model.provider, { models: [...list, entry], known: found || Boolean(same) })
  }
  return [...providers].filter(([, { known: found }]) => found)
}

export default function knownModels(pi) {
  pi.on('session_start', (_event, ctx) => {
    for (const [provider, { models }] of learnedProviders(ctx.modelRegistry.getAll())) {
      const [{ baseUrl, api }] = models
      pi.registerProvider(provider, { baseUrl, api, models })
    }
    // A model that always thinks refuses the "off" it opened with, and the conversation with it.
    pi.setThinkingLevel(pi.getThinkingLevel())
  })
}

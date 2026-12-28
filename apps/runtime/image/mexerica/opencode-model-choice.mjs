// Mexerica: a Bot never starts on a model nobody chose. OpenCode's own default, with no provider
// of ours or the person's behind it, is the free third-party model it ships with; a session on it
// asks for a choice (or a connected AI) before its first message.

/** What the person reads when the turn is refused: the app recognizes it by these words. */
export const NO_MODEL_CHOSEN =
  'No model chosen: connect an AI or choose a model for this Bot before the first message.'

const OWN_PROVIDER = 'opencode/'

/** The model a session reports it runs on, from its configuration options or its model list. */
function currentModel(result) {
  const option = result?.configOptions?.find(
    (entry) => entry.category === 'model' || entry.id === 'model',
  )
  return option?.currentValue ?? result?.models?.currentModelId
}

/**
 * Whether a session just opened still runs on OpenCode's own default: the one it reports is
 * OpenCode's and is not the model saved for it (the conversation's own settings are sent as
 * runtime defaults). A saved model OpenCode no longer offers, or refused, leaves that default
 * in place. A provider of the person's or of ours puts its own model there instead.
 */
export function needsModelChoice(params, result) {
  const saved = params?._meta?.['ai.nuphos/runtimeDefaults']?.model
  const model = currentModel(result)
  return typeof model === 'string' && model !== saved && model.startsWith(OWN_PROVIDER)
}

/** A request that sets the session's model: the person's choice, so the session may run. */
export function choosesModel(message) {
  if (message.method === 'session/set_model') return true
  return message.method === 'session/set_config_option' && message.params?.configId === 'model'
}

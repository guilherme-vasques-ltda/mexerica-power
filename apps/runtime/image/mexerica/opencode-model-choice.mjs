// Mexerica: a Bot never starts on a model nobody chose. OpenCode's own default, with no provider
// of ours or the person's behind it, is the free third-party model it ships with; a session on it
// asks for a choice (or a connected AI) before its first message.

import {
  constants,
  copyFileSync,
  mkdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
} from 'node:fs'
import { dirname, join, sep } from 'node:path'

const MODEL_LIST = join('.cache', 'opencode', 'models.json')

/**
 * Gives a conversation the model list the runtime already downloaded, which the picker offers
 * from. Without one OpenCode opens on the list built into its CLI while it downloads another,
 * and a chosen model missing there is lost before the first message. The file keeps its date,
 * so OpenCode still refreshes it. Only a help: whatever fails here leaves OpenCode to its own
 * list, and nothing is written outside the conversation's home.
 */
export function shareModelList(runtimeHome, sessionHome) {
  const from = join(runtimeHome, MODEL_LIST)
  const to = join(sessionHome, MODEL_LIST)
  const copy = `${to}.${process.pid}.tmp`
  try {
    const listed = statSync(from, { throwIfNoEntry: false })
    if (!listed) return
    const cache = join(realpathSync(sessionHome), '.cache')
    mkdirSync(cache, { recursive: true, mode: 0o700 })
    if (realpathSync(cache) !== cache) return
    mkdirSync(dirname(to), { recursive: true, mode: 0o700 })
    if (!realpathSync(dirname(to)).startsWith(cache + sep)) return
    if (listed.mtime <= (statSync(to, { throwIfNoEntry: false })?.mtime ?? 0)) return
    rmSync(copy, { recursive: true, force: true })
    copyFileSync(from, copy, constants.COPYFILE_EXCL)
    utimesSync(copy, listed.atime, listed.mtime)
    renameSync(copy, to)
  } catch (error) {
    process.stderr.write(`mexerica: could not share the OpenCode model list: ${error.message}\n`)
  }
}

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

/**
 * What a session waiting for a choice reports: no current model. OpenCode names its own default
 * there, which the apps would show as chosen while the first message is still refused.
 */
export function withoutModel(result) {
  if (!result?.configOptions) return result
  return {
    ...result,
    configOptions: result.configOptions.map((entry) =>
      entry.category === 'model' || entry.id === 'model' ? { ...entry, currentValue: '' } : entry,
    ),
  }
}

/** A request that sets the session's model: the person's choice, so the session may run. */
export function choosesModel(message) {
  if (message.method === 'session/set_model') return true
  return message.method === 'session/set_config_option' && message.params?.configId === 'model'
}

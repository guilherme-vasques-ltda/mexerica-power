// Dictation on this computer, as the window reaches it. The switch is a build option: without
// MEXERICA_LOCAL_DICTATION=1 the installer leaves the engine out (brand/desktop-builder.mjs) and
// every call here answers that it is off, with nothing downloaded or read.
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { app, net, utilityProcess } from 'electron'

import { buildAtlasError } from '../../atlas/error.ts'

import { LocalEngine } from './engine.ts'
import { LocalModel } from './model.ts'

import type { LocalDictationStatus } from '../../../shared/mexerica/voice/local-dictation.ts'
import type { EngineProcess } from './engine.ts'

const OFFERED = process.env.MEXERICA_LOCAL_DICTATION === '1'
const workerFile = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'local-dictation-worker.cjs',
)

let opened: { model: LocalModel; engine: LocalEngine } | undefined

function local() {
  if (opened) return opened
  const model = new LocalModel(
    path.join(app.getPath('userData'), 'local-dictation', 'parakeet-tdt-0.6b-v3'),
    (input, init) => net.fetch(input as string, init),
  )
  const engine = new LocalEngine(
    () =>
      utilityProcess.fork(workerFile, [model.dir], {
        serviceName: 'Mexerica Dictation',
        stdio: 'ignore',
      }) as EngineProcess,
  )

  opened = { model, engine }

  return opened
}

export const localDictationChannels = {
  'mexerica:localDictation': async (
    _e: unknown,
    action?: unknown,
  ): Promise<LocalDictationStatus> => {
    if (!OFFERED) return { state: 'off' }
    const { model, engine } = local()

    if (action === 'download') model.download()
    if (action === 'cancel') await model.cancel()
    if (action === 'remove') {
      engine.stop()
      await model.remove()
    }

    return model.status()
  },
  'mexerica:transcribeLocally': async (_e: unknown, wav: unknown) => {
    if (!OFFERED) throw buildAtlasError('Not in this version', 'voice_local_unavailable')
    if (!(wav instanceof Uint8Array))
      throw buildAtlasError('This recording format is not supported', 'voice_audio_invalid')
    const { model, engine } = local()

    if (model.status().state !== 'ready')
      throw buildAtlasError('The speech model is not on this computer', 'voice_local_missing')
    try {
      return { text: await engine.transcribe(wav), language: null }
    } catch {
      throw buildAtlasError('The speech engine stopped', 'voice_local_failed')
    }
  },
}

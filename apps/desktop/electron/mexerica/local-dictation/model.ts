// The speech model of dictation on this computer: four files of NVIDIA's Parakeet TDT 0.6B v3
// (CC BY 4.0), converted for sherpa-onnx, and the Silero filter that finds speech. Each address is
// pinned and each file is kept only when its size and sha256 match, so nothing else is ever loaded.
import { createHash } from 'node:crypto'
import { createWriteStream, statSync } from 'node:fs'
import { mkdir, rename, rm, statfs } from 'node:fs/promises'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import type {
  LocalDictationProblem,
  LocalDictationStatus,
} from '../../../shared/mexerica/voice/local-dictation.ts'

export type ModelFile = { name: string; url: string; size: number; sha256: string }

const PARAKEET =
  'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/1b9656b62082e659d631466eedad15e7fa75b2e0'

export const MODEL_FILES: readonly ModelFile[] = [
  {
    name: 'encoder.int8.onnx',
    url: `${PARAKEET}/encoder.int8.onnx`,
    size: 653_312_901,
    sha256: '75746d7d8c3c386eb12e4a853f97bc821c577f2635aba078777ed3466c5dfd2f',
  },
  {
    name: 'decoder.int8.onnx',
    url: `${PARAKEET}/decoder.int8.onnx`,
    size: 11_845_274,
    sha256: '0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5',
  },
  {
    name: 'joiner.int8.onnx',
    url: `${PARAKEET}/joiner.int8.onnx`,
    size: 6_355_277,
    sha256: 'cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98',
  },
  {
    name: 'tokens.txt',
    url: `${PARAKEET}/tokens.txt`,
    size: 93_939,
    sha256: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d',
  },
  {
    name: 'silero_vad.onnx',
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx',
    size: 643_854,
    sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6',
  },
]

class ModelError extends Error {
  readonly problem: LocalDictationProblem

  constructor(problem: LocalDictationProblem) {
    super(`The dictation model was not downloaded: ${problem}`)
    this.problem = problem
  }
}

export class LocalModel {
  readonly dir: string
  readonly #files: readonly ModelFile[]
  readonly #fetch: typeof fetch
  #download: { stop: AbortController; done: number; finished: Promise<void> } | undefined
  #problem: LocalDictationProblem | undefined

  constructor(dir: string, fetcher: typeof fetch, files = MODEL_FILES) {
    this.dir = dir
    this.#fetch = fetcher
    this.#files = files
  }

  #has = (file: ModelFile) =>
    statSync(path.join(this.dir, file.name), { throwIfNoEntry: false })?.size === file.size

  status(): LocalDictationStatus {
    const bytes = this.#files.reduce((sum, file) => sum + file.size, 0)

    if (this.#download) return { state: 'downloading', bytes, done: this.#download.done }
    if (this.#files.every(this.#has)) return { state: 'ready', bytes }

    return { state: 'missing', bytes, ...(this.#problem ? { problem: this.#problem } : {}) }
  }

  /** Starts the download, once. A file already checked is kept, so a new try goes on from there. */
  download(): void {
    if (this.#download || this.status().state === 'ready') return
    const download = { stop: new AbortController(), done: 0, finished: Promise.resolve() }

    this.#problem = undefined
    this.#download = download
    download.finished = this.#fetchAll(download)
      .catch((error: unknown) => {
        if (!download.stop.signal.aborted)
          this.#problem = error instanceof ModelError ? error.problem : 'other'
      })
      .finally(() => {
        this.#download = undefined
      })
  }

  async cancel(): Promise<void> {
    this.#download?.stop.abort()
    await this.#download?.finished
  }

  async remove(): Promise<void> {
    await this.cancel()
    this.#problem = undefined
    await rm(this.dir, { recursive: true, force: true })
  }

  async #fetchAll(download: { stop: AbortController; done: number }) {
    await mkdir(this.dir, { recursive: true, mode: 0o700 })
    const absent = this.#files.filter((file) => !this.#has(file))
    const needed = absent.reduce((sum, file) => sum + file.size, 0)
    const disk = await statfs(this.dir)

    if (disk.bavail * disk.bsize < needed) throw new ModelError('space')
    download.done = this.#files.reduce((sum, file) => sum + file.size, 0) - needed
    for (const file of absent) await this.#fetchFile(file, download)
  }

  async #fetchFile(file: ModelFile, download: { stop: AbortController; done: number }) {
    const { signal } = download.stop
    const response = await this.#fetch(file.url, { signal }).catch(() => null)

    if (!response?.ok || !response.body) throw new ModelError('download')
    const partial = path.join(this.dir, `${file.name}.partial`)
    const hash = createHash('sha256')
    let size = 0
    const check = new Transform({
      transform(chunk: Buffer, _encoding, next) {
        size += chunk.length
        download.done += chunk.length
        hash.update(chunk)
        next(size > file.size ? new ModelError('checksum') : null, chunk)
      },
    })

    try {
      await pipeline(
        Readable.fromWeb(response.body as never),
        check,
        createWriteStream(partial, { mode: 0o600 }),
        { signal },
      ).catch((error: unknown) => {
        if (error instanceof ModelError) throw error
        throw new ModelError(
          (error as NodeJS.ErrnoException).code === 'ENOSPC' ? 'space' : 'download',
        )
      })
      if (size !== file.size || hash.digest('hex') !== file.sha256) throw new ModelError('checksum')
      await rename(partial, path.join(this.dir, file.name))
    } finally {
      await rm(partial, { force: true })
    }
  }
}

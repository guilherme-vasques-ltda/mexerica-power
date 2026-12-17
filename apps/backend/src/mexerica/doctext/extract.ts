// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { buildDocLimits, extractDocumentText } from './extract-sync'

import type { ExtractOptions } from './extract-sync'
import type { DocKind, ExtractedDocument } from './types'

export { extractDocumentText }
export type { ExtractOptions }

const MAX_CONCURRENT_EXTRACTIONS = 2
let activeExtractions = 0
const waitQueue: (() => void)[] = []

async function acquireSlot(): Promise<void> {
  if (activeExtractions < MAX_CONCURRENT_EXTRACTIONS) {
    activeExtractions++

    return
  }

  await new Promise<void>((resolve) => {
    waitQueue.push(() => {
      activeExtractions++
      resolve()
    })
  })
}

function releaseSlot(): void {
  activeExtractions = Math.max(0, activeExtractions - 1)
  const next = waitQueue.shift()

  if (next) next()
}

type WorkerRes =
  | { id: number; ok: true; result: ExtractedDocument | null }
  | { id: number; ok: false; message: string }

function guessKindFromName(fileName: string): DocKind {
  const dot = fileName.lastIndexOf('.')
  const ext = dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : ''

  if (ext === 'pdf') return 'pdf'
  if (ext === 'docx') return 'docx'
  if (ext === 'xlsx') return 'xlsx'
  if (ext === 'pptx') return 'pptx'
  if (ext === 'csv' || ext === 'tsv') return 'csv'
  if (ext === 'html' || ext === 'htm' || ext === 'xhtml') return 'html'

  return 'text'
}

function errorResult(kind: DocKind, note: string): ExtractedDocument {
  return { kind, status: 'error', note, segments: [], totalChars: 0, truncated: false }
}

async function runInWorker(
  bytes: Uint8Array,
  fileName: string,
  options: ExtractOptions | undefined,
  deadlineAt: number,
): Promise<ExtractedDocument | null> {
  const remainingMs = Math.max(0, deadlineAt - Date.now())
  const fallbackKind = guessKindFromName(fileName)

  if (remainingMs === 0) {
    return errorResult(fallbackKind, 'Document extraction timed out')
  }

  return await new Promise<ExtractedDocument | null>((resolve) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let worker: Worker | undefined

    const finish = (out: ExtractedDocument | null) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      if (worker) void worker.terminate()
      resolve(out)
    }

    const workerUrl = new URL('./extract-worker.ts', import.meta.url)

    try {
      if (!existsSync(fileURLToPath(workerUrl))) {
        finish(extractDocumentText(bytes, fileName, { ...options, deadlineAt }))

        return
      }
      worker = new Worker(workerUrl.href)
    } catch {
      finish(extractDocumentText(bytes, fileName, { ...options, deadlineAt }))

      return
    }

    timer = setTimeout(() => {
      finish(errorResult(fallbackKind, 'Document extraction timed out'))
    }, remainingMs)

    worker.addEventListener('message', (ev: Event) => {
      const data = (ev as MessageEvent<WorkerRes>).data

      if (!data) {
        finish(errorResult(fallbackKind, 'Invalid worker response'))

        return
      }
      finish(data.ok ? data.result : errorResult(fallbackKind, data.message))
    })
    worker.addEventListener('error', (ev: Event) => {
      const msg = (ev as ErrorEvent).message || 'Document extraction worker error'

      finish(errorResult(fallbackKind, msg))
    })
    worker.postMessage({
      id: 1,
      bytes,
      fileName,
      options: { ...options, deadlineAt },
    })
  })
}

export async function extractDocumentTextSafe(
  bytes: Uint8Array,
  fileName: string,
  options?: ExtractOptions,
): Promise<ExtractedDocument | null> {
  if (bytes.byteLength === 0) return null
  const limits = buildDocLimits(options)

  if (bytes.byteLength > limits.maxInputBytes) {
    return extractDocumentText(bytes, fileName, options)
  }
  const deadlineAt = options?.deadlineAt ?? Date.now() + limits.timeoutMs

  await acquireSlot()
  try {
    return await runInWorker(bytes, fileName, options, deadlineAt)
  } finally {
    releaseSlot()
  }
}

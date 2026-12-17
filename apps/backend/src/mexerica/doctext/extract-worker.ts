// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { extractDocumentText } from './extract-sync'

import type { ExtractOptions } from './extract-sync'
import type { ExtractedDocument } from './types'

type WorkerReq = {
  id: number
  bytes: Uint8Array
  fileName: string
  options?: ExtractOptions
}

type WorkerRes =
  | { id: number; ok: true; result: ExtractedDocument | null }
  | { id: number; ok: false; message: string }

const scope = globalThis as unknown as {
  onmessage: ((ev: MessageEvent<WorkerReq>) => void) | null
  postMessage: (msg: WorkerRes) => void
}

scope.onmessage = (ev: MessageEvent<WorkerReq>) => {
  const { id, bytes, fileName, options } = ev.data

  try {
    const result = extractDocumentText(bytes, fileName, options)

    scope.postMessage({ id, ok: true, result })
  } catch (err) {
    scope.postMessage({
      id,
      ok: false,
      message: err instanceof Error ? err.message : 'Document extraction worker failed',
    })
  }
}

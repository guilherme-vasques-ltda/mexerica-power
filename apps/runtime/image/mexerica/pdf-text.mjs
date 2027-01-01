// Mexerica: reads a PDF's page count and text in a worker of its own, so a document that hangs or
// breaks the reader never takes the agent with it.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'

const MAX_MS = 30_000
const MAX_CHARS = 2_000_000

async function read(path) {
  const { getDocumentProxy } = await import('unpdf')
  const document = await getDocumentProxy(new Uint8Array(readFileSync(path)), { verbosity: 0 })
  const pages = []
  let chars = 0
  let words = false
  for (let number = 1; number <= document.numPages && chars < MAX_CHARS; number++) {
    const page = await document.getPage(number)
    const { items } = await page.getTextContent()
    const text = items.map((item) => (item.str ?? '') + (item.hasEOL ? '\n' : '')).join('')
    page.cleanup()
    chars += text.length
    words ||= /\S/u.test(text)
    pages.push(`--- Page ${String(number)} ---\n${text}`)
  }
  return {
    pageCount: document.numPages,
    readPages: pages.length,
    text: words ? pages.join('\n\n').slice(0, MAX_CHARS) : '',
  }
}

/** The PDF's page count and text ('' when it has none, as a scan); rejects when it cannot be read. */
export function readPdf(path) {
  const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { pdf: path } })
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), MAX_MS)
    worker.once('message', (result) => {
      clearTimeout(timer)
      if (result) resolve(result)
      else reject(new Error('unreadable'))
    })
    worker.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
  }).finally(() => worker.terminate())
}

if (!isMainThread && workerData?.pdf)
  read(workerData.pdf).then(
    (result) => parentPort.postMessage(result),
    // The reader's error may quote the document, so only the failure leaves.
    () => parentPort.postMessage(null),
  )

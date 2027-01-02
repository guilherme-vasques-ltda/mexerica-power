import { chrome } from '../../../chrome-extension/chrome-api.ts'
import { pageAddress } from '../../../chrome-extension/mexerica/page-address.ts'

const discover = pageAddress()
let saved: Awaited<ReturnType<typeof discover>>
const loaded = new Set<string>()

async function find() {
  saved = await discover()

  return saved?.address ?? null
}

async function message(phase: 'mark' | 'confirm', marker: string) {
  const bind = saved

  if (!bind || !(await bind.verify()) || saved !== bind) return false
  const { tabId, documentId } = bind.address

  if (phase === 'mark' && !loaded.has(documentId)) {
    const entered = await chrome.scripting.executeScript({
      target: { tabId, documentIds: [documentId] },
      files: ['bound-content.js'],
      world: 'ISOLATED',
    })

    if (entered.length !== 1 || entered[0]?.documentId !== documentId || !bind.current())
      return false
    loaded.add(documentId)
  }
  const answer = await chrome.tabs.sendMessage(tabId, { phase, marker }, { documentId })

  return answer === true && saved === bind && (await bind.verify())
}

Object.assign(globalThis, { find, message })

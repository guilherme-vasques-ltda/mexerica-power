import { chrome } from '../../../chrome-extension/chrome-api.ts'
import { pageAddress } from '../../../chrome-extension/mexerica/page-address.ts'
import { pairChromePage } from '../../../chrome-extension/mexerica/page-link.ts'
import { pageKeyPair } from '../../../shared/mexerica/skyberga-chrome-wire.ts'

const discover = pageAddress()
let saved: Awaited<ReturnType<typeof discover>>
let link: Awaited<ReturnType<typeof pairChromePage>>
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

async function connect(invitation: string) {
  link = await pairChromePage(invitation, 'fixture', await pageKeyPair(), AbortSignal.timeout(5000))

  return !!link
}

async function execute(scope: Parameters<NonNullable<typeof link>['verifier']>[0]) {
  const signal = AbortSignal.timeout(2000)
  const paired = link
  const command = paired && (await paired.verifier(scope)(await paired.poll(signal)))

  if (!command || !paired || !command.data || typeof command.data !== 'object') return false
  const { phase, marker } = command.data as { phase?: string; marker?: string }

  if ((phase !== 'mark' && phase !== 'confirm') || typeof marker !== 'string') return false
  return paired.answer(command, await message(phase, marker), signal)
}

Object.assign(globalThis, { find, connect, execute })

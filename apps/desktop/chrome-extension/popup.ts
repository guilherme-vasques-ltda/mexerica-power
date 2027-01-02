import { normalizeOrigin } from '../electron/mexerica/cua-browser-policy.ts'
import { chromePageCopy } from '../shared/mexerica/skyberga-chrome-copy.ts'
import { isRecord } from '../src/mexerica/chrome-agent/arguments.ts'
import { MAX_ORIGINS } from '../src/mexerica/chrome-agent/contract.ts'

import { chrome } from './chrome-api.ts'
import { mountChromePagePopup } from './mexerica/page-popup.ts'
import { popupCopy } from './mexerica/page-popup-copy.ts'
import { permissionPattern } from './navigation.ts'

function node<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id)

  if (!element) throw new Error('Missing popup control')

  return element as T
}

const status = node('status')
const form = node<HTMLFormElement>('site-form')
const site = node<HTMLInputElement>('site')
const list = node('sites')
const pair = node<HTMLButtonElement>('pair')
const handBack = node<HTMLButtonElement>('return')
const stop = node<HTMLButtonElement>('stop')
const pageSettings = node('skyberga-page-permission')

declare const __SKYBERGA_CHROME_PAGES__: boolean

const chromePages = typeof __SKYBERGA_CHROME_PAGES__ !== 'undefined' && __SKYBERGA_CHROME_PAGES__

let origins: string[] = []
let connected = false

async function showChromePages(): Promise<void> {
  await mountChromePagePopup(pageSettings, navigator.language)
  if (pageSettings.hidden || pageSettings.nextElementSibling?.classList.contains('popup-agent'))
    return
  const { lang, dir } = chromePageCopy(navigator.language)
  const agent = document.createElement('details')
  const summary = document.createElement('summary')

  agent.className = 'popup-agent'
  summary.lang = lang
  summary.dir = dir
  summary.textContent = popupCopy[lang][2]
  agent.append(summary, status, form, list, pair, handBack, stop)
  pageSettings.after(agent)
}

if (chromePages) void showChromePages()

async function update(): Promise<void> {
  const result = await chrome.runtime.sendMessage({ type: 'status' })

  if (!isRecord(result)) return
  connected = result.connected === true
  status.textContent = connected ? 'Connected to Desktop' : 'Disconnected'
  handBack.hidden = result.paused !== true
  pair.disabled = connected || origins.length === 0
  form.hidden = connected
  render()
}

function render(): void {
  list.replaceChildren()
  for (const origin of origins) {
    const item = document.createElement('li')

    item.textContent = origin
    if (!connected) {
      const remove = document.createElement('button')

      remove.textContent = 'Remove'
      remove.addEventListener('click', () => {
        origins = origins.filter((value) => value !== origin)
        void persist().catch(failed)
      })
      item.append(remove)
    }
    list.append(item)
  }
}

async function persist(): Promise<void> {
  await chrome.storage.local.set({ origins })
  render()
  pair.disabled = connected || origins.length === 0
}

const failed = () => {
  status.textContent = 'The action could not be completed.'
}

form.addEventListener('submit', (event) => {
  event.preventDefault()
  const origin = normalizeOrigin(site.value)

  if (connected || !origin || origins.length >= MAX_ORIGINS) return
  void chrome.permissions
    .request({ origins: [permissionPattern(origin)] })
    .then(async (granted) => {
      if (!granted) return
      origins = [...new Set([...origins, origin])]
      site.value = ''
      await persist()
    })
    .catch(failed)
})

pair.addEventListener('click', () => {
  status.textContent = 'Press Ctrl+V or Command+V here to paste the invitation.'
})
document.addEventListener('paste', (event) => {
  const invite = event.clipboardData?.getData('text/plain')

  if (chromePages && event.isTrusted && invite?.startsWith('skyberga.')) {
    event.preventDefault()
    void chrome.runtime
      .sendMessage({ type: 'page-pair', invite: invite.slice('skyberga.'.length) })
      .then(async (result) => {
        if (isRecord(result) && result.ok === true) await showChromePages()
      })
      .catch(failed)

    return
  }
  if (document.activeElement !== pair) return
  event.preventDefault()

  if (!invite || connected) return
  status.textContent = 'Confirm the connection in Mexerica Desktop.'
  void chrome.runtime
    .sendMessage({ type: 'pair', invite, origins })
    .then(async (result) => {
      if (isRecord(result) && result.ok === true) await update()
      else status.textContent = 'Pairing failed. Copy a new invitation from Desktop.'
    })
    .catch(failed)
})

for (const [button, type] of [
  [stop, 'stop'],
  [handBack, 'hand-back'],
] as const)
  button.addEventListener('click', () => {
    void chrome.runtime.sendMessage({ type }).then(update).catch(failed)
  })

void chrome.storage.local
  .get(['origins'])
  .then(async (saved) => {
    origins = Array.isArray(saved.origins)
      ? saved.origins.filter((item): item is string => typeof item === 'string')
      : []
    await update()
  })
  .catch(failed)

import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import type { ChromePagePermission } from '../../shared/mexerica/skyberga-chrome-permission'

const params = new URLSearchParams(location.search)
const language = params.get('lang') ?? 'pt-BR'
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const fixture = document.getElementById('fixture')!

localStorage.setItem('nuphos.locale', language)
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

if (params.get('view') === 'keys') {
  const { pageBrowserKey } = await import('../../chrome-extension/mexerica/page-key-store')
  const saved = await pageBrowserKey(false)
  const pair = saved ?? (await pageBrowserKey(true))

  fixture.role = 'status'
  fixture.textContent =
    !pair || pair.privateKey.extractable ? 'Unavailable' : saved ? 'Reused' : 'New'
} else if (params.get('view') === 'frame') {
  await import('../../src/index.css')
  const { chromePageCopy } = await import('../../shared/mexerica/skyberga-chrome-copy')
  const copy = chromePageCopy(language)

  fixture.dir = copy.dir
  fixture.lang = copy.lang
  fixture.role = 'status'
  fixture.className =
    'mx-auto mt-12 max-w-sm rounded-xl border border-line-control bg-surface p-4 text-[13px] text-secondary'
  fixture.textContent = copy.frame
} else if (params.get('view') === 'popup') {
  await import('../../chrome-extension/popup.css')
  const { mountChromePagePopup } = await import('../../chrome-extension/mexerica/page-popup')
  let setting: ChromePagePermission = {
    available: true,
    enabled: true,
    scope: 'selected',
    sites: ['https://example.org'],
    openSite: 'https://example.test',
  }
  const title = document.createElement('h1')
  const header = document.createElement('header')
  const status = document.createElement('p')
  const face = document.createElement('img')
  const section = document.createElement('section')

  header.className = 'chrome-popup-header'
  face.className = 'chrome-popup-face'
  face.src = '/mexerica/mexeriquinhas/berga/128/livre-1.webp'
  face.alt = ''
  title.textContent = 'Mexerica'
  status.id = 'status'
  status.textContent = 'Desktop conectado'
  section.id = 'skyberga-page-permission'
  fixture.style.cssText = 'width:378px;margin:18px auto;border:1px solid #e2e4e9;border-radius:16px'
  header.append(face, title, status)
  fixture.append(header, section)
  await mountChromePagePopup(section, language, async (change) => {
    if (change) {
      setting =
        'addOpenSite' in change
          ? { ...setting, sites: [...setting.sites, 'https://example.test'] }
          : { ...setting, ...change }
    }

    return setting
  })
} else {
  await import('@fontsource-variable/nunito')
  await import('../../src/index.css')
  const { ChromePageSetup } = await import('../../src/mexerica/skyberga/ChromePageSetup')

  function Fixture() {
    const [open, setOpen] = useState(true)

    return (
      <ChromePageSetup
        open={open}
        onDismiss={() => setOpen(false)}
        onContinue={(scope) => {
          document.body.dataset.scope = scope

          return Promise.resolve(true)
        }}
      />
    )
  }

  createRoot(fixture).render(<Fixture />)
}

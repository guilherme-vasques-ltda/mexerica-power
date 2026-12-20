import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type {
  LegalConsentStatus,
  LegalConsentUpdateInput,
  LegalDocId,
  LegalDocumentPayload,
} from '../../../shared/mexerica/legal-consent'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  writable: true,
  value: dom.navigator,
})
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
  configurable: true,
  writable: true,
  value: true,
})

let savedPayloads: LegalConsentUpdateInput[] = []
let readDocs: LegalDocId[] = []

const fakeDoc = (doc: LegalDocId): LegalDocumentPayload => ({
  doc,
  version: '2026-12-19',
  url: doc === 'terms' ? 'https://www.mexerica.app/terms/' : 'https://www.mexerica.app/privacy/',
  title: doc === 'terms' ? 'Terms of Service' : 'Privacy Policy',
  updatedLabel: 'Last updated: December 19, 2026',
  sections: [{ heading: 'Overview', paragraphs: ['Official published document text.'] }],
})

const pendingStatus: LegalConsentStatus = {
  version: '2026-12-19',
  terms: {
    requiredVersion: '2026-12-19',
    version: null,
    accepted: false,
    acceptedAt: null,
    updatedAt: null,
  },
  privacy: {
    requiredVersion: '2026-12-19',
    version: null,
    accepted: false,
    acceptedAt: null,
    updatedAt: null,
  },
  allAccepted: false,
}

Object.defineProperty(dom, 'api', {
  configurable: true,
  writable: true,
  value: {
    mexericaLegalConsentSave: (input: LegalConsentUpdateInput) => {
      savedPayloads.push(input)
      const now = '2026-12-20T15:40:00.000Z'

      return Promise.resolve({
        version: '2026-12-19',
        terms: {
          requiredVersion: '2026-12-19',
          version: '2026-12-19',
          accepted: Boolean(input.terms?.accepted),
          acceptedAt: now,
          updatedAt: now,
        },
        privacy: {
          requiredVersion: '2026-12-19',
          version: '2026-12-19',
          accepted: Boolean(input.privacy?.accepted),
          acceptedAt: now,
          updatedAt: now,
        },
        allAccepted: Boolean(input.terms?.accepted && input.privacy?.accepted),
      })
    },
    mexericaLegalDocumentRead: (doc: LegalDocId) => {
      readDocs.push(doc)

      return Promise.resolve(fakeDoc(doc))
    },
    appOpenExternal: () => Promise.resolve(),
  },
})

const { LegalConsentStep } = await import('./LegalConsentStep')
const { createRoot } = await import('react-dom/client')

beforeEach(() => {
  savedPayloads = []
  readDocs = []
  dom.document.body.innerHTML = ''
})

test('blocks acceptance until both Terms and Privacy are checked and reads official docs in-app', async () => {
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)
  let acceptedCount = 0

  await act(async () =>
    root.render(
      createElement(LegalConsentStep, {
        status: pendingStatus,
        onAccepted: () => {
          acceptedCount += 1
        },
      }),
    ),
  )

  const submitBtn = () =>
    [...host.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Accept and continue',
    ) as unknown as HTMLButtonElement | undefined

  assert.equal(submitBtn()?.disabled, true)
  assert.match(host.textContent ?? '', /Pending/)

  // Open Terms in-app reader dialog
  const readButtons = [...host.querySelectorAll('button')].filter(
    (b) => b.textContent?.trim() === 'Read in app',
  ) as unknown as HTMLButtonElement[]

  assert.equal(readButtons.length, 2)
  await act(async () => {
    readButtons[0].click()
  })
  assert.deepEqual(readDocs, ['terms'])
  assert.match(dom.document.body.textContent ?? '', /Official published document text\./)

  // Checking only one keeps Accept disabled
  const termsBox = host.querySelector('#legal-consent-terms') as unknown as HTMLInputElement
  const privacyBox = host.querySelector('#legal-consent-privacy') as unknown as HTMLInputElement

  await act(async () => {
    termsBox.click()
  })
  assert.equal(submitBtn()?.disabled, true)

  // Checking both enables Accept and submits both document versions
  await act(async () => {
    privacyBox.click()
  })
  assert.equal(submitBtn()?.disabled, false)

  await act(async () => {
    submitBtn()?.click()
  })
  assert.equal(acceptedCount, 1)
  assert.equal(savedPayloads.length, 1)
  assert.deepEqual(savedPayloads[0], {
    terms: { version: '2026-12-19', accepted: true },
    privacy: { version: '2026-12-19', accepted: true },
  })

  await act(async () => root.unmount())
})

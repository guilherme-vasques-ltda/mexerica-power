import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useEffect } from 'react'

import type { DriveOperation } from '../drive/contract'
import type { PdfSource } from '../../components/agent/panel/MediaPreview'

const dom = new Window()
const bytes = new TextEncoder().encode('%PDF-1.7')
const uploads: DriveOperation[] = []
let prints = 0
let errors = 0
let drive = false

Object.assign(dom, {
  api: {
    mexericaReportPdf: async (html: string) => {
      assert.equal(html, '<p>125</p>')
      if (++prints === 1) throw new Error('Print failed')

      return bytes
    },
    mexericaDrive: async (team: string, op: DriveOperation) => {
      assert.equal(team, 'team')
      uploads.push(op)

      return uploads.length === 1
        ? { ok: false, status: 503, message: 'offline' }
        : { ok: true, value: true }
    },
  },
})
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, value })
}

mock.module('./snapshot', () => ({ snapshotOf: async () => '<p>125</p>' }))
mock.module('../../components/agent/artifacts/ArtifactFrame', () => ({
  ArtifactFrame: ({ onReady }: { onReady: (frame: unknown) => void }) => {
    useEffect(() => onReady({ contentWindow: {} }), [])

    return <span>Interactive</span>
  },
}))
mock.module('../../components/agent/panel/MediaPreview', () => ({
  PdfFrame: ({ source }: { source: PdfSource }) => {
    assert.deepEqual(source.bytes, bytes)

    return <span>Viewer</span>
  },
}))
mock.module('../../components/ui/button', () => ({
  Button: ({ children, disabled, onClick }: React.ComponentProps<'button'>) => (
    <button type="button" disabled={disabled} onClick={onClick}>
      {children}
    </button>
  ),
}))
mock.module('../../components/ui/toast', () => ({
  toast: { apiError: () => errors++, success: () => undefined },
}))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))
mock.module('../drive/useDriveEnabled', () => ({ useDriveEnabled: () => drive }))

test('retry printing, then save only the displayed PDF on request and recover from a failed upload', async () => {
  const { createRoot } = await import('react-dom/client')
  const { ReportPage } = await import('./ReportPage')
  const host = dom.document.createElement('div')
  const root = createRoot(host as unknown as HTMLElement)
  const render = () =>
    act(async () => {
      root.render(
        <ReportPage
          teamId="team"
          version={{
            kind: 'html',
            title: 'Março',
            version: 2,
            content: '<p>125</p>',
            toolCallId: 'a',
            artifactId: 'march',
          }}
          report={{ pdf: true, show: () => undefined }}
          onError={assert.fail}
        />,
      )
    })
  const click = async (name: string) => {
    const button = [...host.querySelectorAll('button')].find((item) => item.textContent === name)

    assert.ok(button, name)
    await act(async () => {
      button.click()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }

  await render()
  assert.match(host.textContent, /Preview unavailable/)
  await click('Try again')
  assert.match(host.textContent, /Viewer/)
  assert.doesNotMatch(host.textContent, /Save to Drive/)
  drive = true
  await render()
  assert.equal(uploads.length, 0)
  await click('Save to Drive')
  assert.equal(errors, 1)
  await click('Save to Drive')
  assert.equal(prints, 2)
  assert.equal(uploads.length, 2)
  assert.deepEqual(uploads[0], uploads[1])
  assert.deepEqual(uploads[1], {
    kind: 'upload',
    target: { scope: 'personal' },
    userId: 'owner',
    folder: '',
    name: 'Março v2.pdf',
    contentType: 'application/pdf',
    bytes: bytes.buffer,
  })
  await click('Saved in Drive')
  assert.equal(uploads.length, 2)
  await act(async () => root.unmount())
  await dom.happyDOM.close()
})

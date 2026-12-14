import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import type { DeliveryDraft } from './offline-delivery-model'

const scope = {
  device: 'fixture-device',
  hub: 'fixture-hub',
  user: 'fixture-user',
  team: 'fixture-team',
}
const draft: DeliveryDraft = {
  scope,
  id: 'first-message',
  conversationId: 'first-conversation',
  text: 'Keep this request on reload',
  status: 'waiting',
  revision: 0,
  files: [
    {
      status: 'ready',
      selection: {
        path: 'fixture/report.txt',
        uploadId: 'one',
        size: 4,
        mtimeMs: 1,
        sha256: 'a'.repeat(64),
      },
    },
    {
      status: 'unconfirmed',
      selection: {
        path: 'fixture/table.txt',
        uploadId: 'two',
        size: 4,
        mtimeMs: 1,
        sha256: 'b'.repeat(64),
      },
    },
  ],
}

async function snapshot(
  row: DeliveryDraft | undefined,
  options?: { offline?: boolean; uploading?: boolean },
) {
  const loaded = await import('./OfflineDeliveryLab').catch(() => null)

  expect(loaded).not.toBeNull()
  const Lab = loaded!.OfflineDeliveryLab

  return renderToStaticMarkup(
    <Lab
      items={row ? [row] : []}
      offline={options?.offline === true}
      busy={options?.uploading === true}
      progress={options?.uploading ? { two: 46 } : {}}
      onAction={() => {}}
      onDiscard={() => {}}
      onReselect={() => {}}
      onCancelFile={() => {}}
    />,
  )
}

test('the first conversation shows a confirmed sibling and a separate uncertain attachment', async () => {
  const markup = await snapshot(draft)

  expect(markup).toContain('report.txt')
  expect(markup).toContain('table.txt')
  expect(markup).toContain('Ready')
  expect(markup).toContain('Checking')
  expect(markup).toContain('Keep this request on reload')
  expect(markup).toContain('Check delivery')
  expect(markup).not.toContain('Try now')
  expect(markup).not.toContain('fixture/')
  expect(markup).not.toContain('first-conversation')
})

test('bytes in flight have a progress bar, unlike a file waiting offline', async () => {
  const uploading = await snapshot(draft, { uploading: true })
  const pending = {
    ...draft,
    files: draft.files.map((file) => ({ ...file, status: 'pending' as const })),
  }
  const offline = await snapshot(pending, { offline: true })

  expect(uploading).toContain('<progress')
  expect(uploading).toContain('value="46"')
  expect(uploading).toContain('Cancel · table.txt')
  expect(uploading).not.toContain('Cancel · report.txt')
  expect(offline).toContain('Waiting for connection')
  expect(offline).not.toContain('<progress')
})

test('the message receipt has a check action and cleanup removes the local queue', async () => {
  const checking = await snapshot({ ...draft, status: 'unconfirmed' })
  const empty = await snapshot(undefined)

  expect(checking).toContain('Delivery unconfirmed')
  expect(checking).toContain('Check delivery')
  expect(empty).not.toContain('Queued on this device')
  expect(empty).not.toContain(draft.text)
})

test('an expired attachment can be reselected before admission without offering the same action after admission', async () => {
  const expired = {
    ...draft,
    files: draft.files.map((item, index) =>
      index ? { ...item, status: 'expired' as const } : item,
    ),
  }

  expect(await snapshot(expired)).toContain('Choose file · table.txt')
  expect(await snapshot({ ...expired, status: 'unconfirmed' })).not.toContain('Choose file')
})

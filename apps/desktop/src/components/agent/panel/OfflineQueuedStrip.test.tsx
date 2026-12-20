import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

test('the local queue distinguishes waiting messages from uncertain delivery', async () => {
  const loaded = await import('./OfflineQueuedStrip').catch(() => null)

  expect(loaded).not.toBeNull()
  const Strip = loaded!.OfflineQueuedStrip
  const html = renderToStaticMarkup(
    <Strip
      offline={false}
      items={[
        { id: 'one', text: 'First fixture', state: 'unconfirmed' },
        { id: 'two', text: 'Second fixture', state: 'offline' },
      ]}
      onDiscard={() => {}}
      onTry={() => {}}
    />,
  )

  expect(html).toContain('Delivery unconfirmed')
  expect(html).toContain('Queued on this device')
  expect(html).toContain('Check delivery')
  expect(html).toContain('Try now')
  expect(html).toContain('Cancel')
})

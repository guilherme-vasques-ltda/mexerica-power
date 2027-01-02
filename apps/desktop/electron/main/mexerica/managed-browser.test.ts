// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { strict as assert } from 'node:assert'
import { test } from 'node:test'

import { managedBrowser } from './managed-browser.ts'

test('the managed browser requires explicit opt-in on its host', async () => {
  for (const setting of [undefined, '', 'off', 'true', 'invalid']) {
    const browser = managedBrowser(undefined, setting, () =>
      assert.fail('unexpected status change'),
    )

    await browser.start()
    assert.equal(browser.status(), 'disabled')
  }

  const enabled = managedBrowser(undefined, 'on', () => assert.fail('unexpected status change'))

  await enabled.start()
  assert.equal(enabled.status(), 'missing')
})

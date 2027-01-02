// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { CloudLogo } from './CloudLogo'

// Run with: cd apps/desktop && bun test src/components/CloudLogo.test.tsx

test('every mark that once came from another site is a file of the app', () => {
  for (const provider of ['discord', 'huawei', 'resend', 'trello', 'upstash'] as const) {
    const sources = [
      ...renderToStaticMarkup(<CloudLogo provider={provider} />).matchAll(/src="([^"]+)"/gu),
    ]

    assert.ok(sources.length > 0, provider)
    for (const [, src] of sources)
      assert.ok(existsSync(join(import.meta.dirname, '../../public', src)), src)
  }
})

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { readConnectorDiagnostic } from './connector-diagnostic.ts'

const diagnostic = (extra: object) => ({
  content: [
    {
      type: 'text',
      text: JSON.stringify({
        connectorDiagnostic: {
          version: 1,
          provider: 'mcp',
          appName: 'orders',
          category: 'outcome_unknown',
          probeAt: '2027-01-02T00:00:00.000Z',
          retryable: false,
          ...extra,
        },
      }),
    },
  ],
})

test('an answer that came incomplete is told apart from any other unknown outcome', () => {
  assert.equal(readConnectorDiagnostic(diagnostic({ incomplete: true }))?.incomplete, true)
  assert.equal(readConnectorDiagnostic(diagnostic({}))?.incomplete, undefined)
})

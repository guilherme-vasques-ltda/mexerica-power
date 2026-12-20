// The shared table of cases (packages/redaction/src/cases.ts), run against the server's pipeline.
// The server's own scanner hides more than the shared rules (a harmless parameter may go too), so
// here only a leak fails; what the shared rules keep is proven in the package.
import { describe, expect, test } from 'bun:test'

import {
  REDACTION_CASES,
  UNCHANGED_TEXTS,
  caseLeaks,
} from '../../../../../packages/redaction/src/cases.ts'

import { redactReportText } from './index'

describe('redactReportText', () => {
  test.each(REDACTION_CASES.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    expect(caseLeaks(c, redactReportText(c.input))).toEqual([])
  })

  test.each(REDACTION_CASES.map((c) => [c.name, c] as const))(
    '%s: cleaning it again changes nothing',
    (_name, c) => {
      const once = redactReportText(c.input)

      expect(redactReportText(once)).toBe(once)
    },
  )

  test.each(UNCHANGED_TEXTS)('keeps %p', (text) => {
    expect(redactReportText(text)).toBe(text)
  })
})

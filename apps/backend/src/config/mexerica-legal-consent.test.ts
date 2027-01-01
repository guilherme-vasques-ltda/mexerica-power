import { expect, test } from 'bun:test'

import { BUILT_IN_LEGAL_VERSION, legalConsentVersion } from './mexerica-legal-consent'

test('the server can ask for a later version, never an earlier one', () => {
  for (const same of [undefined, '', ' ', '2026-12-28.2', BUILT_IN_LEGAL_VERSION])
    expect(legalConsentVersion(same)).toBe(BUILT_IN_LEGAL_VERSION)
  expect(legalConsentVersion(' 2027-01-02 ')).toBe('2027-01-02')
  expect(legalConsentVersion('2026-12-30.1')).toBe('2026-12-30.1')
})

test('a date that does not exist stops the server instead of asking for the wrong one', () => {
  for (const wrong of ['2027-02-30', '02/01/2027', '2027-1-2', '2027-01-02.0', '2027-01-02.1.1'])
    expect(() => legalConsentVersion(wrong)).toThrow('MEXERICA_LEGAL_CONSENT_VERSION')
})

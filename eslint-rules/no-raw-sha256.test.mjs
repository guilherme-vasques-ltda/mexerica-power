import { RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'

import rule from './no-raw-sha256.js'

const ruleTester = new RuleTester({
  languageOptions: { ecmaVersion: 'latest', sourceType: 'module', parser: tseslint.parser },
})
const options = [{ from: '@/mexerica/sha256-hex' }]
const errors = [{ messageId: 'raw', data: options[0] }]

ruleTester.run('no-raw-sha256', rule, {
  valid: [
    'sha256Hex(token)',
    // Another shape of the same hash, another hash, and one fed in parts.
    "createHash('sha256').update(value).digest('base64url')",
    "createHash('sha1').update(value).digest('hex')",
    "createHash('sha256').update(name).update(value).digest('hex')",
  ].map((code) => ({ code, options })),

  invalid: [
    // As they were in bot-bridge/store.ts, device-apps/installations.ts and calendly/notices.ts.
    "export const hash = (input: string) => createHash('sha256').update(input).digest('hex')",
    `export function hashInstallationCredential(credential: string): string {
  return createHash('sha256').update(credential).digest('hex')
}`,
    "const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')",
  ].map((code) => ({ code, options, errors })),
})

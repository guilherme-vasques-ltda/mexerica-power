import { RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'

import rule from './no-raw-duplicate-key.js'

const ruleTester = new RuleTester({
  languageOptions: { ecmaVersion: 'latest', sourceType: 'module', parser: tseslint.parser },
})
const options = [{ from: '@/mexerica/duplicate-key' }]
const errors = [{ messageId: 'raw', data: options[0] }]

ruleTester.run('no-raw-duplicate-key', rule, {
  valid: [
    'if (!isDuplicateKey(error)) throw error',
    'if (error.code === 11001) retry()',
    // A fake error of a test, and a number that only happens to be the same.
    "Object.assign(new Error('taken'), { code: 11000 })",
    'wait(11000)',
  ].map((code) => ({ code, options })),

  invalid: [
    // As they were in calendly/connect.ts, mail/accounts.ts, linear/links.ts and whatsapp/session-rows.ts.
    `const duplicate = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000`,
    'if (error instanceof MongoServerError && error.code === 11000) return saveAccount(row)',
    'if ((error as { code?: unknown }).code !== 11000) throw error',
    'const DUPLICATE_KEY = 11000',
  ].map((code) => ({ code, options, errors })),
})

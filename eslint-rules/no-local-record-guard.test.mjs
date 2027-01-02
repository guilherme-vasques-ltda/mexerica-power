import { RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'

import rule from './no-local-record-guard.js'

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
    parser: tseslint.parser,
  },
})
const options = [{ from: '@/mexerica/is-record' }]
const errors = [{ messageId: 'copied', data: options[0] }]

ruleTester.run('no-local-record-guard', rule, {
  valid: [
    "import { isRecord } from '@/mexerica/is-record'\nisRecord(x)",
    // An array passes this one, so it is another check.
    "const isObject = (v) => typeof v === 'object' && v !== null",
    // It asks for more than an object.
    "const isPolicy = (v) => typeof v === 'object' && v !== null && !Array.isArray(v) && 'mode' in v",
    "const isText = (v) => typeof v === 'string' && v !== null && !Array.isArray(v)",
    "const ok = (v, w) => typeof v === 'object' && v !== null && !Array.isArray(v)",
    "const mixed = (v) => typeof v === 'object' && w !== null && !Array.isArray(v)",
    "if (typeof v === 'object' && v !== null && !Array.isArray(v)) read(v)",
  ].map((code) => ({ code, options })),

  invalid: [
    // As it was in official-mcp/policy.ts.
    `const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)`,
    // As it was in mcp-extras/prompts-client.ts.
    `function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}`,
    // As it was in context-budget-content.ts, in another order.
    `export const isObject = (value: unknown): value is Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value)`,
    "const check = function (v) { return !Array.isArray(v) && typeof v === 'object' && v !== null }",
  ].map((code) => ({ code, options, errors })),
})

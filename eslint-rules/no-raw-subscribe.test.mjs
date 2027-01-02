import { RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'

import rule from './no-raw-subscribe.js'

const ruleTester = new RuleTester({
  languageOptions: { ecmaVersion: 'latest', sourceType: 'module', parser: tseslint.parser },
})
const options = [{ from: 'shared/mexerica/subscribe-to' }]
const errors = [{ messageId: 'raw', data: { ...options[0], set: 'listeners' } }]

ruleTester.run('no-raw-subscribe', rule, {
  valid: [
    'const subscribe = subscribeTo(listeners)',
    // It does something else besides, or leaves another set.
    'const on = (l) => { listeners.add(l); start(); return () => { listeners.delete(l) } }',
    'const on = (l) => { listeners.add(l); return () => { listeners.delete(l); stop() } }',
    'const on = (l) => { listeners.add(l); return () => { others.delete(l) } }',
  ].map((code) => ({ code, options })),

  invalid: [
    // As they were in conversation-move/moveStore.ts, berga/shell.ts, voice/read-aloud.ts and
    // voice/live-call/scopes.ts.
    `export function subscribeMoves(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}`,
    `const subscribe = (listener: () => void) => {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}`,
    `export function onReadingChange(listener: () => void): () => void {
  listeners.add(listener)

  return () => listeners.delete(listener)
}`,
    `export const onScopeChange = (listener: () => void) => {
  listeners.add(listener)

  return () => listeners.delete(listener)
}`,
  ].map((code) => ({ code, options, errors })),
})

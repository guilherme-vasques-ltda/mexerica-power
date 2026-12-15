// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

import { STYLE_ATTRIBUTE, STYLE_KEY, applyStyle, readStyle, saveStyle } from './style.ts'

function memory(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))

  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
    values,
  }
}
const broken = {
  getItem: () => {
    throw new Error('blocked')
  },
  setItem: () => {
    throw new Error('blocked')
  },
  removeItem: () => {
    throw new Error('blocked')
  },
}

function element() {
  const attributes = new Map<string, string>()
  const classes = new Set<string>()

  return {
    setAttribute: (name: string, value: string) => void attributes.set(name, value),
    removeAttribute: (name: string) => void attributes.delete(name),
    getAttribute: (name: string) => attributes.get(name) ?? null,
    classList: {
      add: (name: string) => void classes.add(name),
      has: (name: string) => classes.has(name),
    },
  }
}

test('missing, unknown or unreadable means the Mexerica style', () => {
  assert.equal(readStyle(memory()), 'mexerica')
  assert.equal(readStyle(memory({ [STYLE_KEY]: 'neon' })), 'mexerica')
  assert.equal(readStyle(broken), 'mexerica')
  assert.equal(readStyle(memory({ [STYLE_KEY]: 'classic' })), 'classic')
})

test('choosing a style sets or clears the attribute and keeps the choice', () => {
  const root = element()
  const storage = memory()

  applyStyle('classic', root as unknown as Element)
  assert.equal(root.getAttribute(STYLE_ATTRIBUTE), 'classic')
  assert.equal(saveStyle('classic', storage), true)
  assert.equal(storage.values.get(STYLE_KEY), 'classic')

  applyStyle('mexerica', root as unknown as Element)
  assert.equal(root.getAttribute(STYLE_ATTRIBUTE), null)
  assert.equal(saveStyle('mexerica', storage), true)
  assert.equal(storage.values.has(STYLE_KEY), false)
})

test('a blocked storage reports that the choice was not kept', () => {
  assert.equal(saveStyle('classic', broken), false)
  assert.equal(saveStyle('classic', undefined), false)
})

const html = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8')
const bootStart = html.indexOf('<script>') + '<script>'.length
const bootScript = html.slice(bootStart, html.indexOf('</script>', bootStart))

function boot(storage: Pick<Storage, 'getItem'>, systemLight = false) {
  const root = element()

  // eslint-disable-next-line sonarjs/code-eval -- runs the app's own index.html boot script
  runInNewContext(bootScript, {
    localStorage: storage,
    document: { documentElement: root },
    window: { matchMedia: () => ({ matches: systemLight }) },
  })

  return { style: root.getAttribute(STYLE_ATTRIBUTE), light: root.classList.has('light') }
}

test('before the first paint, the boot script applies the mode and the style', () => {
  assert.ok(bootScript.includes(STYLE_KEY))
  assert.deepEqual(boot(memory()), { style: null, light: false })
  assert.deepEqual(boot(memory({ [STYLE_KEY]: 'neon' })), { style: null, light: false })
  assert.deepEqual(boot(memory({ [STYLE_KEY]: 'classic' })), { style: 'classic', light: false })
  assert.deepEqual(boot(memory({ 'atlas.theme': 'light', [STYLE_KEY]: 'classic' })), {
    style: 'classic',
    light: true,
  })
  assert.deepEqual(boot(memory({ 'atlas.theme': 'system' }), true), { style: null, light: true })
})

test('an older preference with only the mode opens as before', () => {
  assert.deepEqual(boot(memory({ 'atlas.theme': 'light' })), { style: null, light: true })
  assert.deepEqual(boot(memory({ 'atlas.theme': 'dark' })), { style: null, light: false })
})

test('a storage that fails for the style still applies the mode', () => {
  const storage = {
    getItem: (key: string) => {
      if (key === STYLE_KEY) throw new Error('blocked')

      return 'light'
    },
  }

  assert.deepEqual(boot(storage), { style: null, light: true })
  assert.deepEqual(boot(broken), { style: null, light: false })
})

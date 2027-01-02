/* eslint-disable sonarjs/code-eval -- the fake WebContents evaluates the app's fixed script against a fake DOM. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { createContext, runInContext } from 'node:vm'
import { inspectCornerPage } from './page-state.ts'
import type { WebContents } from 'electron'

class Field {
  labels = []
  type: string

  constructor(type: string) {
    this.type = type
  }

  getAttribute(name: string) {
    return name === 'type' ? this.type : null
  }

  checkVisibility() {
    return true
  }

  getClientRects() {
    return [1]
  }
}

function documentOf(
  lines: (string | { text: string; block?: object; control?: boolean })[],
  fields: Field[] = [],
) {
  const frame: { framesInSubtree: unknown[] } = { framesInSubtree: [] }
  const context = createContext({
    HTMLInputElement: Field,
    HTMLTextAreaElement: Field,
    NodeFilter: { SHOW_TEXT: 4 },
    document: {
      readyState: 'complete',
      body: {},
      querySelector: () => null,
      querySelectorAll: () => fields,
      createTreeWalker() {
        const nodes = lines.map((line) => ({
          textContent: typeof line === 'string' ? line : line.text,
          parentElement: {
            closest: (selector: string) => {
              if (typeof line === 'string') return null
              if (selector.startsWith('a, ')) return line.control ? {} : null
              if (selector.startsWith('p, ')) return line.block ?? null

              return null
            },
            checkVisibility: () => true,
            getClientRects: () => [1],
          },
        }))

        return { nextNode: () => nodes.shift() }
      },
    },
  })
  const page = {
    mainFrame: frame,
    isDestroyed: () => false,
    executeJavaScriptInIsolatedWorld: async (_world: number, scripts: { code: string }[]) =>
      structuredClone(runInContext(scripts[0]!.code, context)),
  } as unknown as WebContents

  frame.framesInSubtree.push(frame)

  return { page, frame }
}

test('a password field stays protected after the page shows its value as text', async () => {
  const field = new Field('password')
  const { page } = documentOf(['recovery phrase'], [field])

  assert.deepEqual(await inspectCornerPage(page, () => true, false), { kind: 'credential' })
  field.type = 'text'
  assert.deepEqual(await inspectCornerPage(page, () => true, true), { kind: 'credential' })
})

test('frames and secret text block inspection before anything can reach a caller', async () => {
  const open = documentOf(['Find available rooms'])
  const protectedPage = documentOf(['Seu código de verificação é 482913'])

  assert.deepEqual(await inspectCornerPage(open.page, () => true, true), {
    kind: 'ready',
    excerpt: 'Find available rooms',
  })
  assert.deepEqual(await inspectCornerPage(protectedPage.page, () => true, true), {
    kind: 'blocked',
  })
  open.frame.framesInSubtree.push({})
  assert.deepEqual(await inspectCornerPage(open.page, () => true, false), { kind: 'blocked' })
})

test('a reading gives one useful excerpt instead of the full page and control labels', async () => {
  const block = {}
  const { page } = documentOf([
    { text: 'Pesquisar', control: true },
    'Pousada de teste',
    { text: 'Preço:', block },
    { text: '43 unidades', block },
    { text: 'Mês', control: true },
    { text: 'Detalhes da cobrança', block: {} },
  ])

  assert.deepEqual(await inspectCornerPage(page, () => true, true), {
    kind: 'ready',
    excerpt: 'Preço: 43 unidades',
  })
  assert.deepEqual(
    await inspectCornerPage(documentOf([{ text: 'Enviar', control: true }]).page, () => true, true),
    { kind: 'ready', excerpt: '' },
  )
  assert.deepEqual(
    await inspectCornerPage(
      documentOf([
        { text: 'Preço: 43 unidades', block },
        { text: 'Seu código de verificação é 482913', control: true },
      ]).page,
      () => true,
      true,
    ),
    { kind: 'blocked' },
  )
})

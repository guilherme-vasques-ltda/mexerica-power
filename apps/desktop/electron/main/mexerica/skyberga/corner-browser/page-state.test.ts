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

function documentOf(lines: string[], fields: Field[] = []) {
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
        const nodes = lines.map((textContent) => ({
          textContent,
          parentElement: {
            closest: () => false,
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
    lines: ['Find available rooms'],
  })
  assert.deepEqual(await inspectCornerPage(protectedPage.page, () => true, true), {
    kind: 'blocked',
  })
  open.frame.framesInSubtree.push({})
  assert.deepEqual(await inspectCornerPage(open.page, () => true, false), { kind: 'blocked' })
})

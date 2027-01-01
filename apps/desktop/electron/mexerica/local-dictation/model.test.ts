import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { LocalModel } from './model.ts'

import type { TestContext } from 'node:test'

const pinned = (name: string, text: string) => ({
  name,
  url: `https://models.test/${name}`,
  size: text.length,
  sha256: createHash('sha256').update(text).digest('hex'),
})
const FILES = [pinned('first.onnx', 'first model'), pinned('second.onnx', 'second model')]
const BYTES = 'first model'.length + 'second model'.length

function setup(t: TestContext, answers: Record<string, () => Response | Promise<Response>>) {
  const root = mkdtempSync(path.join(tmpdir(), 'local-dictation-'))
  const asked: string[] = []
  const model = new LocalModel(
    path.join(root, 'model'),
    async (input) => {
      const name = String(input).split('/').at(-1)!

      asked.push(name)

      return answers[name]!()
    },
    FILES,
  )

  t.after(() => rmSync(root, { recursive: true, force: true }))

  return { model, asked }
}

async function settled(model: LocalModel) {
  while (model.status().state === 'downloading') await new Promise((done) => setTimeout(done, 2))

  return model.status()
}

test('nothing is asked of the network until the person downloads the model', async (t) => {
  const { model, asked } = setup(t, {
    'first.onnx': () => new Response('first model'),
    'second.onnx': () => new Response('second model'),
  })

  assert.deepEqual(model.status(), { state: 'missing', bytes: BYTES })
  assert.deepEqual(asked, [])
  model.download()
  model.download()
  assert.deepEqual(await settled(model), { state: 'ready', bytes: BYTES })
  assert.deepEqual(asked, ['first.onnx', 'second.onnx'])
  await model.remove()
  assert.equal(model.status().state, 'missing')
  assert.equal(existsSync(model.dir), false)
})

test('a file that does not match is not kept, and a new try goes on from the checked ones', async (t) => {
  let second = 'second MODEL'
  const { model, asked } = setup(t, {
    'first.onnx': () => new Response('first model'),
    'second.onnx': () => new Response(second),
  })

  model.download()
  assert.deepEqual(await settled(model), { state: 'missing', bytes: BYTES, problem: 'checksum' })
  assert.deepEqual(readdirSync(model.dir), ['first.onnx'])
  second = 'second model, and more than it should have'
  model.download()
  assert.deepEqual(await settled(model), { state: 'missing', bytes: BYTES, problem: 'checksum' })
  second = 'second model'
  model.download()
  assert.equal((await settled(model)).state, 'ready')
  assert.deepEqual(asked, ['first.onnx', 'second.onnx', 'second.onnx', 'second.onnx'])
})

test('a refused or broken answer says the download stopped', async (t) => {
  const { model } = setup(t, { 'first.onnx': () => new Response('', { status: 503 }) })

  model.download()
  assert.deepEqual(await settled(model), { state: 'missing', bytes: BYTES, problem: 'download' })
})

test('cancelling leaves no part of a file and no problem to show', async (t) => {
  const { model } = setup(t, {
    'first.onnx': () =>
      new Response(
        new ReadableStream({
          start: (controller) => controller.enqueue(new TextEncoder().encode('first')),
        }),
      ),
  })

  model.download()
  while (!existsSync(path.join(model.dir, 'first.onnx.partial')))
    await new Promise((done) => setTimeout(done, 2))
  await model.cancel()
  assert.deepEqual(model.status(), { state: 'missing', bytes: BYTES })
  assert.deepEqual(readdirSync(model.dir), [])
})

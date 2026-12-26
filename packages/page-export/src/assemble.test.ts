import assert from 'node:assert/strict'
import test from 'node:test'

import { PageTooLargeError, assemblePage } from './assemble.ts'

const TEXTS = {
  liveData: 'live',
  remoteModule: 'module',
  importsMore: (url: string) => `more ${url}`,
}
const SCRIPT = 'https://cdn.jsdelivr.net/npm/a.js'
const bytes = (text: string) => new TextEncoder().encode(text)
const build = (content: string, files: Record<string, string> = {}, max?: number) =>
  assemblePage(
    { kind: 'html', title: 'A <b>', content },
    async (url) => (url in files ? { contentType: 'text/css', bytes: bytes(files[url]!) } : null),
    TEXTS,
    max,
  )

test('what cannot be saved ahead is said in the words of the caller', async () => {
  const page = await build(
    `<script src="${SCRIPT}" type="module"></script><script type="module">import "https://unpkg.com/b"</script>` +
      '<img src="https://example.test/a.png"><script>fetch("https://example.test")</script>',
    { [SCRIPT]: 'import "https://unpkg.com/c"' },
  )

  assert.deepEqual(page.missing.sort(), [
    'https://example.test/a.png',
    'live',
    'module',
    `more ${SCRIPT}`,
  ])
  assert.match(page.content, /<title>A &lt;b&gt;<\/title>/)
})

test('a file used many times stops at the limit instead of filling the memory', async () => {
  const tag = `<script src="${SCRIPT}"></script>`
  const files = { [SCRIPT]: 'x'.repeat(1000) }

  assert.ok((await build(tag.repeat(10), files, 10_000)).content.length > 10_000)
  await assert.rejects(build(tag.repeat(11), files, 10_000), PageTooLargeError)
  const loop = 'https://unpkg.com/loop.css'

  await assert.rejects(
    build(
      `<link rel="stylesheet" href="${loop}">`,
      { [loop]: `@import "${loop}";`.repeat(500) },
      2_000_000,
    ),
    PageTooLargeError,
  )
})

test('openings that never close are read once, not once each', async () => {
  const css = 'https://unpkg.com/a.css'
  const at = performance.now()

  await build('<script '.repeat(30_000) + '<style>'.repeat(30_000) + '<meta '.repeat(30_000))
  await build(`<link rel="stylesheet" href="${css}">`, {
    [css]: 'url('.repeat(200_000) + '@import '.repeat(100_000),
  })
  assert.ok(performance.now() - at < 5000)
})

test('a page keeps its own viewport and gets one when it has none', async () => {
  const count = async (html: string) =>
    (await build(html)).content.split('viewport-fit=cover').length - 1

  assert.equal(await count('<meta charset="utf-8"><meta content="x" name=viewport>'), 0)
  assert.equal(await count('<meta charset="utf-8"><p>name=viewport</p>'), 1)
})

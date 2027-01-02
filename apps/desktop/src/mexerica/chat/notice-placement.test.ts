import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('the notices of the window are placed from the message box', () => {
  const css = read('./notice-placement.css')
  const name = /\.composer-surface \{\s*anchor-name: (--[\w-]+);/u.exec(css)?.[1]

  assert.ok(name)
  assert.match(css, new RegExp(`\\.app-notices \\{\\s*bottom: calc\\(anchor\\(${name} top,`, 'u'))
  assert.match(read('../../main.tsx'), /notice-placement\.css/u)
  assert.match(read('../../components/ui/ToastProvider.tsx'), /app-notices/u)
})

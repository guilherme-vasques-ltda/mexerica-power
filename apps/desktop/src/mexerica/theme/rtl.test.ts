import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const src = new URL('../../', import.meta.url)
const ARROW = /<(?:ChevronLeft|ChevronRight|ArrowLeft|ArrowRight|Chevron)\b(?:=>|[^>])*>/g

test('rtl.css alone turns arrows around; an icon that does it again points the wrong way', () => {
  const twice = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.tsx'))
    .filter((file) =>
      (readFileSync(new URL(file, src), 'utf8').match(ARROW) ?? []).some((icon) =>
        /rtl:\S*(?:rotate|scale-x)/.test(icon),
      ),
    )

  assert.deepEqual(twice, [])
})

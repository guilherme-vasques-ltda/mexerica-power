import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'bun:test'

// Berga is written "Berga" wherever people see it. Identifiers (BERGA_*, agent.berga) are not text.
const SHOUTED = /(?<![A-Za-z_])BERGA(?![A-Za-z_])/
const ROOTS = [join(import.meta.dirname, '..', '..')]

/** The code of a source file without its comments, which nobody sees. */
function code(source: string): string {
  let out = ''
  let at = 0

  for (let open = source.indexOf('/*'); open !== -1; open = source.indexOf('/*', at)) {
    out += source.slice(at, open)
    const close = source.indexOf('*/', open + 2)

    at = close === -1 ? source.length : close + 2
  }
  out += source.slice(at)

  return out
    .split('\n')
    .map((line) => {
      const comment = line.search(/(^|\s)\/\//)

      return comment === -1 ? line : line.slice(0, comment)
    })
    .join('\n')
}

function sources(root: string): string[] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !entry.name.includes('.test.'),
    )
    .map((entry) => join(entry.parentPath, entry.name))
}

test('no text people see spells Berga in capitals', () => {
  const shouted = ROOTS.flatMap(sources).filter((path) =>
    SHOUTED.test(code(readFileSync(path, 'utf8'))),
  )

  assert.deepEqual(shouted, [])
})

test('the chat title and the sender use the one name', async () => {
  const { BERGA_NAME } = await import('./marker')
  const { BERGA_TITLE } = await import('./identity')

  assert.equal(BERGA_NAME, 'Berga')
  assert.equal(BERGA_TITLE, BERGA_NAME)
})

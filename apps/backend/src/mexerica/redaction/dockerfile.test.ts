// The server image keeps only what the Dockerfile copies: a shared package the server imports
// at run time has to be copied there too, or the server fails to start.
import { readFileSync } from 'node:fs'

import { Glob } from 'bun'
import { describe, expect, test } from 'bun:test'

const backend = new URL('../../../', import.meta.url).pathname
const dockerfile = readFileSync(`${backend}Dockerfile`, 'utf8')

function importedPackages(): Set<string> {
  const found = new Set<string>()

  for (const file of new Glob('src/**/*.ts').scanSync(backend)) {
    if (file.endsWith('.test.ts')) continue
    const source = readFileSync(`${backend}${file}`, 'utf8')

    for (const [, name] of source.matchAll(/from '(?:\.\.\/)+packages\/([\w-]+)\/src\//g)) {
      if (name) found.add(name)
    }
  }

  return found
}

describe('server image', () => {
  test('copies every shared package the server imports by path', () => {
    const packages = importedPackages()

    expect(packages.has('redaction')).toBe(true)
    for (const name of packages) {
      expect(dockerfile).toContain(`COPY packages/${name}/src /packages/${name}/src`)
    }
  })
})

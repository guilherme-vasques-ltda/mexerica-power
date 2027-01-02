import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, test } from 'bun:test'

import { REDIS_USER_RULES } from './store'

const read = (name: string) =>
  readFileSync(join(import.meta.dirname, '../../../../../deploy/mexerica', name), 'utf8')
const override = read('docker-compose.override.yml')
const web = read('web.compose.yml')

/** The shell script a file gives Redis to run. */
const redisScript = (recipe: string) => {
  const service = recipe.slice(recipe.indexOf('\n  redis:\n'))
  const script = service.slice(service.indexOf('command:\n      - |\n'))

  return script
    .slice(0, script.indexOf('exec docker-entrypoint.sh'))
    .split('\n')
    .slice(2)
    .filter(Boolean)
}

describe('the recipe of the page’s server', () => {
  test('leaves an installation without its file as it was', () => {
    expect(override).not.toMatch(/MEXERICA_WEB(?![A-Z])/u)
    expect(override).not.toContain('web-sessions')
  })

  test('keeps everything the recipe already tells Redis to do', () => {
    const before = redisScript(override)
    const after = redisScript(web)

    expect(before.length).toBeGreaterThan(3)
    expect(after.filter((line) => before.includes(line))).toEqual(before)
  })

  test('has Redis save an accepted message before it says so', () => {
    for (const recipe of [override, web])
      expect(redisScript(recipe).join('\n')).toContain('appendfsync always')
  })

  test('creates the Redis user with the rules the server was tested with', () => {
    expect(web).toContain(`user mexerica-web on >%s ${REDIS_USER_RULES}\\n`)
  })

  test('gives the page’s server no password of the database or of all of Redis', () => {
    const service = web.slice(web.indexOf('\n  web:\n'), web.indexOf('\nnetworks:\n'))

    expect(service).not.toContain('MONGODB')
    expect(service).not.toContain('REDIS_PASSWORD:?')
    expect(service).toContain('networks: [default, web-sessions]')
  })
})

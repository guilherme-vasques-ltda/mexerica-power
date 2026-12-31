import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, test } from 'bun:test'

import { REDIS_USER_RULES } from './store'

const deploy = readFileSync(
  join(import.meta.dirname, '../../../../../deploy/mexerica/docker-compose.override.yml'),
  'utf8',
)

describe('the recipe of the page’s server', () => {
  test('creates the Redis user with the rules the server was tested with', () => {
    expect(deploy).toContain(`user mexerica-web on >%s ${REDIS_USER_RULES}\\n`)
  })

  test('starts only when asked for, and takes no password of the database or of all of Redis', () => {
    const service = deploy.slice(
      deploy.indexOf('\n  web:\n'),
      deploy.indexOf('# O Sentinel aponta'),
    )

    expect(service).toContain('profiles: [web]')
    expect(service).not.toContain('MONGODB')
    expect(service).not.toContain('REDIS_PASSWORD:?')
    expect(service).toContain('networks: [default, web-sessions]')
  })
})

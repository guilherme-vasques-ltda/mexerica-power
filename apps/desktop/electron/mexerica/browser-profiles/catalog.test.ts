import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { Catalog, partitionOf, scopeKey } from './catalog.ts'
import { guardPermissions, permitOnce } from './permissions.ts'
import type { Session, WebContents } from 'electron'

test('profiles persist by account, team and Bot without ever sharing the previous installation implicitly', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'browser-profiles-'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'test.json')
  const catalog = new Catalog(file)
  const owner = scopeKey('server', 'owner', 'team')
  const other = scopeKey('server', 'owner', 'other')
  const personal = catalog.personal(owner)
  const work = catalog.create(owner, 'work', 'Store')
  const temp = catalog.create(owner, 'temporary')
  const agent = catalog.agent(owner, 'one')
  const second = catalog.agent(owner, 'two')

  assert.notEqual(partitionOf(personal), 'persist:browser')
  assert.equal(partitionOf(temp).startsWith('persist:'), false)
  assert.equal(
    new Set([personal, work, temp, agent, second, catalog.personal(other)].map(partitionOf)).size,
    6,
  )
  assert.throws(() => catalog.get(other, work.id))
  assert.throws(() => catalog.get(owner, 'persist:browser'))
  assert.equal(partitionOf(catalog.create(owner, 'legacy')), 'persist:browser')
  assert.throws(() => catalog.create(other, 'legacy'))
  catalog.rename(owner, work.id, 'North')
  const reloaded = new Catalog(file)

  assert.equal(reloaded.get(owner, work.id).name, 'North')
  assert.equal(partitionOf(reloaded.get(owner, work.id)), partitionOf(work))
  assert.equal(reloaded.agent(owner, 'one').id, agent.id)
  assert.equal(reloaded.personal(owner).id, personal.id)
  assert.throws(() => reloaded.get(owner, temp.id))
  reloaded.remove(owner, work.id)
  assert.throws(() => new Catalog(file).get(owner, work.id))
  assert.throws(() => catalog.remove(owner, personal.id))
})

test('a restart keeps unverified clicks private and a stale approval cannot dispatch twice', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bot-clicks-'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'profiles.json')
  const catalog = new Catalog(file)
  const { id } = catalog.agent('owner', 'bot')
  const first = catalog.clicks('owner', id)
  const other = catalog.clicks('owner', id)
  const description = 'https://shop.example\\nSend order'
  const simultaneous = other.prepare(description)
  const click = first.prepare(description)

  assert.equal(click.repeat, false)
  assert.equal(click.commit(), true)
  assert.equal(simultaneous.commit(), false)
  assert.doesNotMatch(readFileSync(file, 'utf8'), /shop|order/)
  const reopened = new Catalog(file).clicks('owner', id)

  assert.equal(reopened.prepare(description).repeat, true)
  assert.equal(other.prepare(description).commit(), true)
  first.verified()
  assert.equal(first.prepare(description).repeat, true)
  other.verified()
  assert.equal(new Catalog(file).clicks('owner', id).prepare(description).repeat, false)
})

test('site access belongs to one request from the matching top-level page and expires on navigation', () => {
  const origin = 'https://shop.example'
  const page = Object.assign(new EventEmitter(), {
    getURL: () => origin + '/home',
  }) as unknown as WebContents
  let request!: Parameters<Session['setPermissionRequestHandler']>[0]

  guardPermissions({
    setPermissionRequestHandler(h) {
      request = h
    },
    setPermissionCheckHandler() {},
    setDevicePermissionHandler() {},
  })
  const ask = (isMainFrame = true, requestingUrl = origin) => {
    let answer: boolean | undefined

    request?.(
      page,
      'geolocation',
      (ok) => {
        answer = ok
      },
      { isMainFrame, requestingUrl } as never,
    )

    return answer
  }

  assert.equal(ask(), false)
  permitOnce(page, origin, 'geolocation')
  assert.equal(ask(false), false)
  assert.equal(ask(true, 'https://other.example'), false)
  assert.equal(ask(), true)
  assert.equal(ask(), false)
  permitOnce(page, origin, 'geolocation')
  page.emit('did-start-navigation')
  assert.equal(ask(), false)
  permitOnce(page, origin, 'geolocation')
  permitOnce(page, origin, null)
  assert.equal(ask(), false)
  assert.throws(() => permitOnce(page, 'http://shop.example', 'media'))
})

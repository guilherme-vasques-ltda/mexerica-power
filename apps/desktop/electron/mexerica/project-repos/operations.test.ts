/* eslint-disable sonarjs/no-os-command-from-path */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { FOLDER_MOVED } from '../../../shared/mexerica/project-folders.ts'

import { runRepoLink } from './operations.ts'

import type { LinkedRepo } from './linked.ts'
import type { LinkDeps } from './operations.ts'

const projectId = '00000000-0000-4000-8000-000000000001'
const fullName = 'acme/site'
const locate = { kind: 'locateRepo' as const, projectId, fullName }
const unlink = { kind: 'unlinkRepo' as const, projectId, fullName }

function setup(t: { after: (done: () => void) => void }) {
  const home = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'mexerica-link-')))
  const root = path.join(home, 'Mexerica', 'loja')
  const state = { links: [] as LinkedRepo[], answer: null as string | null, looks: 0 }

  t.after(() => rmSync(home, { recursive: true, force: true }))

  const deps: LinkDeps = {
    owner: 'o',
    appData: path.join(home, 'config', 'app'),
    project: async () => ({ id: projectId, folder: 'Mexerica/loja', repos: [{ fullName }] }),
    localFolder: async () => root,
    look: async () => ++state.looks,
    pick: async () => state.answer,
    links: {
      read: () => state.links,
      write: (links) => {
        state.links = links
      },
    },
  }
  const checkout = (name: string, url = 'https://github.com/acme/site.git') => {
    const folder = path.join(home, name)

    mkdirSync(folder, { recursive: true })
    execFileSync('git', ['init', '-q', folder])
    execFileSync('git', ['-C', folder, 'remote', 'add', 'origin', url])

    return folder
  }

  return { home, root, state, deps, checkout, site: path.join(root, 'site') }
}

test('the picked folder is linked, changed and let go, always under the repository’s own name', async (t) => {
  const { state, deps, checkout, site } = setup(t)
  const first = checkout('code/site')
  const second = checkout('code/outra')

  state.answer = first
  assert.deepEqual(await runRepoLink('t', locate, deps), { ok: true, value: 1 })
  assert.equal(realpathSync(site), first)
  state.answer = second
  await runRepoLink('t', locate, deps)
  assert.equal(realpathSync(site), second)
  assert.deepEqual(
    state.links.map(({ path: folder, name }) => [folder, name]),
    [[second, 'site']],
  )
  await runRepoLink('t', unlink, deps)
  assert.deepEqual([state.links, existsSync(site)], [[], false])
  for (const folder of [first, second]) assert.equal(existsSync(path.join(folder, '.git')), true)
})

test('giving up, or picking a folder that is not the repository, changes nothing', async (t) => {
  const { home, state, deps, checkout, site } = setup(t)
  const folder = checkout('code/site')
  const other = checkout('code/outro', 'https://github.com/outra/site.git')

  state.answer = folder
  await runRepoLink('t', locate, deps)
  const before = structuredClone(state.links)

  state.answer = null
  assert.equal((await runRepoLink('t', locate, deps)).ok, true)
  for (const [answer, code] of [
    [other, 'other_repository'],
    [home, 'too_broad'],
    // The app's own data is in it, with the list of the folders an Agent may use.
    [checkout('config'), 'too_broad'],
  ] as const) {
    state.answer = answer
    const refused = await runRepoLink('t', locate, deps)

    assert.deepEqual([refused.ok, 'code' in refused && refused.code], [false, code])
  }
  assert.deepEqual(state.links, before)
  assert.equal(realpathSync(site), folder)
})

test('a copy in the project’s folder stays: it is used as it is, and the link takes another name', async (t) => {
  const { state, deps, checkout, site } = setup(t)
  const inside = checkout('Mexerica/loja/site')

  state.answer = checkout('code/site')
  await runRepoLink('t', locate, deps)
  assert.deepEqual([state.links[0]?.name, realpathSync(site)], ['site-2', inside])
  state.answer = inside
  await runRepoLink('t', locate, deps)
  assert.deepEqual([state.links, existsSync(`${site}-2`)], [[], false])
  assert.equal(existsSync(path.join(inside, '.git')), true)
})

test('only a repository of a project the server lists, with its folder in place', async (t) => {
  const { state, deps, checkout } = setup(t)

  state.answer = checkout('code/site')
  await assert.rejects(runRepoLink('t', { ...locate, fullName: 'acme/other' }, deps))
  await assert.rejects(runRepoLink('t', locate, { ...deps, project: async () => null }))
  const moved = await runRepoLink('t', locate, { ...deps, localFolder: async () => null })

  assert.equal(!moved.ok && moved.status, FOLDER_MOVED)
  assert.deepEqual(state.links, [])
})

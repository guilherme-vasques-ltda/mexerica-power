/* eslint-disable sonarjs/no-os-command-from-path */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { folderIdentity } from '../../project-workspaces/paths.ts'

import {
  isCheckoutOf,
  isLinkedRepos,
  linkedFolder,
  placeLink,
  removeLink,
  sameRepo,
} from './linked.ts'

const key = { owner: 'o', teamId: 't', projectId: 'p', fullName: 'acme/site' }

function place(t: { after: (done: () => void) => void }) {
  const home = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'mexerica-linked-')))

  t.after(() => rmSync(home, { recursive: true, force: true }))

  return { home, root: path.join(home, 'Mexerica', 'loja') }
}

function checkout(folder: string, remotes: Record<string, string>) {
  mkdirSync(folder, { recursive: true })
  execFileSync('git', ['init', '-q', folder])
  for (const [name, url] of Object.entries(remotes))
    execFileSync('git', ['-C', folder, 'remote', 'add', name, url])
  writeFileSync(path.join(folder, 'a.txt'), 'um')
}

test('a folder is a repository’s own by its remotes, whatever the folder is called', async (t) => {
  const { home } = place(t)
  const mine = path.join(home, 'code', 'meu-site')
  const fork = path.join(home, 'code', 'fork')
  const other = path.join(home, 'code', 'site')
  const plain = path.join(home, 'code', 'plain')

  checkout(mine, { origin: 'git@github.com:Acme/Site.git' })
  checkout(fork, {
    origin: 'https://github.com/ana/site.git',
    upstream: 'https://github.com/acme/site',
  })
  checkout(other, { origin: 'https://github.com/outra/site.git' })
  mkdirSync(path.join(mine, 'src'))
  mkdirSync(plain)
  assert.equal(await isCheckoutOf(mine, 'acme/site'), true)
  assert.equal(await isCheckoutOf(fork, 'acme/site'), true)
  for (const folder of [other, plain, path.join(mine, 'src'), path.join(home, 'nothing')])
    assert.equal(await isCheckoutOf(folder, 'acme/site'), false)
})

const linkTo = (folder: string) => ({ ...key, path: folder, identity: 'i' })

test('the link leads to the folder, and taking it out leaves every file', async (t) => {
  const { home, root } = place(t)
  const folder = path.join(home, 'code', 'meu-site')

  checkout(folder, { origin: 'https://github.com/acme/site.git' })
  const linked = await placeLink(root, linkTo(folder))

  assert.deepEqual([linked.root, linked.name], [root, 'site'])
  assert.deepEqual(await placeLink(root, linked), linked)
  assert.equal(realpathSync(path.join(root, 'site')), folder)
  await removeLink(linked)
  await removeLink(linked)
  assert.equal(existsSync(path.join(root, 'site')), false)
  assert.equal(existsSync(path.join(folder, 'a.txt')), true)
})

test('a copy or a link already there is never touched: the new link gets another name', async (t) => {
  const { home, root } = place(t)
  const folder = path.join(home, 'code', 'site')
  const elsewhere = path.join(home, 'private')

  checkout(folder, { origin: 'https://github.com/acme/site.git' })
  checkout(path.join(root, 'site'), { origin: 'https://github.com/acme/site.git' })
  mkdirSync(elsewhere)
  symlinkSync(elsewhere, path.join(root, 'site-2'), 'junction')
  const linked = await placeLink(root, linkTo(folder), ['Site-3'])

  assert.equal(linked.name, 'site-4')
  await removeLink({ ...linked, name: 'site' })
  await removeLink({ ...linked, name: 'site-2' })
  assert.equal(existsSync(path.join(root, 'site', 'a.txt')), true)
  assert.equal(realpathSync(path.join(root, 'site-2')), elsewhere)
})

test('the link follows the project to another folder, and a name from outside it is not used', async (t) => {
  const { home, root } = place(t)
  const folder = path.join(home, 'code', 'site')
  const next = path.join(home, 'Trabalho')

  checkout(folder, { origin: 'https://github.com/acme/site.git' })
  const moved = await placeLink(next, await placeLink(root, linkTo(folder)))

  assert.deepEqual([moved.root, moved.name], [next, 'site'])
  assert.equal(existsSync(path.join(root, 'site')), false)
  assert.equal(realpathSync(path.join(next, 'site')), folder)
  await removeLink(moved)
  for (const name of ['../site', 'a/b', '..', ''])
    assert.match((await placeLink(next, { ...moved, name })).name, /^site(?:-\d)?$/u)
})

test('a picked folder that moved or was replaced is no longer the one picked', async (t) => {
  const { home } = place(t)
  const folder = path.join(home, 'code', 'site')

  checkout(folder, { origin: 'https://github.com/acme/site.git' })
  const linked = { ...key, ...(await folderIdentity(folder)), root: home, name: 'site' }

  assert.equal(await linkedFolder(linked), folder)
  renameSync(folder, `${folder}-old`)
  assert.equal(await linkedFolder(linked), null)
  mkdirSync(folder)
  assert.equal(await linkedFolder(linked), null)
})

test('what is kept is read only when well formed, and belongs to one account and project', () => {
  const linked = { ...key, path: '/x', identity: 'i', root: '/p', name: 'site' }

  assert.equal(isLinkedRepos([linked]), true)
  for (const bad of [null, {}, [null], [{ ...linked, name: 1 }], [key]])
    assert.equal(isLinkedRepos(bad), false)
  assert.equal(sameRepo(linked, { ...key, fullName: 'Acme/Site' }), true)
  for (const other of [{ owner: 'x' }, { teamId: 'x' }, { projectId: 'x' }, { fullName: 'a/b' }])
    assert.equal(sameRepo(linked, { ...key, ...other }), false)
})

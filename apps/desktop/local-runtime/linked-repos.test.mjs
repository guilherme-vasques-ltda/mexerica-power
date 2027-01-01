import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname as home, join } from 'node:path'
import { test } from 'node:test'

import {
  mexericaLinkedFolders,
  mexericaLinkedForCodex,
  mexericaLinkedRepos,
  mexericaRelinkClaude,
} from './mexerica/linked-repos.mjs'

const owner = 'ana'

function setup(t) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'mexerica-linked-')))
  const at = (...names) => {
    const folder = join(home, ...names)

    mkdirSync(folder, { recursive: true })

    return folder
  }

  t.after(() => rmSync(home, { recursive: true, force: true }))
  const [root, other, site] = [at('loja'), at('bosque'), at('code', 'site')]
  const file = join(at('app'), 'folders.json')
  const keep = (repos) => writeFileSync(file, JSON.stringify({ folders: [], repos }))

  symlinkSync(site, join(root, 'site'), 'junction')

  return { file, keep, root, other, site, at }
}

const told = async (cwd, file, over = {}) => {
  const params = { cwd, ...over }

  await mexericaLinkedRepos(params, file, owner)

  return params.additionalDirectories
}

test('a session in the project’s folder is told of the folders linked there', async (t) => {
  const { file, keep, root, site } = setup(t)

  keep([{ owner, root, name: 'site', path: site }])
  assert.deepEqual(await told(root, file), [site])
  assert.deepEqual(await told(root, file, { additionalDirectories: ['/x', site] }), ['/x', site])
})

test('a link an Agent made, or another project’s, gives nothing', async (t) => {
  const { file, keep, root, other, site, at } = setup(t)
  const secret = at('private')

  symlinkSync(secret, join(root, 'extra'), 'junction')
  symlinkSync(site, join(other, 'site'), 'junction')
  keep([{ owner, root, name: 'site', path: site }])
  assert.deepEqual(await told(root, file), [site])
  for (const cwd of [other, at('loja', 'sub'), '/nowhere'])
    assert.equal(await told(cwd, file), undefined)
  // The link leads elsewhere now, or is gone.
  keep([{ owner, root, name: 'site', path: secret }])
  assert.equal(await told(root, file), undefined)
  keep([{ owner, root, name: 'nothing', path: site }])
  assert.equal(await told(root, file), undefined)
})

test('a linked folder that became a link itself gives nothing, not even where it leads', async (t) => {
  const { file, keep, root, site, at } = setup(t)
  const secret = at('private')

  keep([{ owner, root, name: 'site', path: site }])
  rmSync(site, { recursive: true })
  symlinkSync(secret, site, 'junction')
  assert.equal(await told(root, file), undefined)
})

test('another account’s folders give nothing, nor does one that holds the list', async (t) => {
  const { file, keep, root, site, at } = setup(t)

  keep([{ owner: 'bia', root, name: 'site', path: site }])
  assert.equal(await told(root, file), undefined)
  symlinkSync(at('app'), join(root, 'app'), 'junction')
  keep([{ owner, root, name: 'app', path: at('app') }])
  assert.equal(await told(root, file), undefined)
})

test('a folder the Agent reaches through another gives nothing by itself', async (t) => {
  const { file, keep, root, site, at } = setup(t)
  const [inside, deeper] = [at('loja', 'sub', 'repo'), at('code', 'site', 'lib', 'repo')]
  const link = (name, path) => {
    symlinkSync(path, join(root, name), 'junction')

    return { owner, root, name, path }
  }

  keep([{ owner, root, name: 'site', path: site }, link('inside', inside), link('deeper', deeper)])
  assert.deepEqual(await told(root, file), [site])
  // One folder may be the checkout of two repositories.
  keep([{ owner, root, name: 'site', path: site }, link('same', site)])
  assert.deepEqual(await told(root, file), [site])
})

test('a project’s own Bot is given the project’s folder while the app says so', async (t) => {
  const { file, keep, root, site, other, at } = setup(t)
  const given = (bots) =>
    writeFileSync(join(home(file), 'mexerica-project-bots.json'), JSON.stringify({ bots }))
  const own = at('bot')
  const folders = (conversation) => mexericaLinkedFolders(own, file, owner, conversation)

  keep([{ owner, root, name: 'site', path: site }])
  assert.deepEqual(await folders('one'), [])
  given({ one: { owner, root } })
  assert.deepEqual(await folders('one'), [root, site])
  for (const conversation of ['two', undefined]) assert.deepEqual(await folders(conversation), [])
  // Another account's, one that became a link, and one that holds the app's own data.
  symlinkSync(other, at('links') + '/project', 'junction')
  for (const over of [
    { owner: 'bia', root },
    { owner, root: join(at('links'), 'project') },
    { owner, root: home(home(file)) },
  ]) {
    given({ one: over })
    assert.deepEqual(await folders('one'), [])
  }
  // The person picked no folder for any project, so there is no list of them.
  rmSync(file)
  given({ one: { owner, root } })
  assert.deepEqual(await folders('one'), [root])
})

test('Codex is not given one in a temporary folder, where it writes without asking', async (t) => {
  const { file, keep, root, site } = setup(t)

  keep([{ owner, root, name: 'site', path: site }])
  assert.deepEqual(await told(root, file), [site])
  assert.deepEqual(await mexericaLinkedForCodex(root, undefined, file, owner), [])
})

test('without the file, or with a broken one, the session starts as before', async (t) => {
  const { file, root } = setup(t)

  assert.equal(await told(root, undefined), undefined)
  assert.equal(await told(root, file), undefined)
  for (const text of ['{', '{}', '{"repos":[null]}', '{"repos":{}}']) {
    writeFileSync(file, text)
    assert.equal(await told(root, file), undefined)
  }
})

test('an open Claude session starts again once its folders changed, never under a turn', async (t) => {
  const { file, keep, root, site } = setup(t)
  const session = { creationParams: { cwd: root }, turnQueue: [{ settled: true }] }
  const agent = { sessions: { one: session } }
  const look = async () => {
    session.needsSignOutRespawn = false
    await mexericaRelinkClaude(agent, 'one', file, owner)

    return [session.needsSignOutRespawn, session.creationParams.additionalDirectories ?? []]
  }

  keep([])
  assert.deepEqual(await look(), [false, []])
  keep([{ owner, root, name: 'site', path: site }])
  session.turnQueue.push({ settled: false })
  assert.deepEqual(await look(), [false, []])
  session.turnQueue.pop()
  assert.deepEqual(await look(), [true, [site]])
  assert.deepEqual(await look(), [false, [site]])
  // Unlinked: the folder is taken back with the next message.
  keep([])
  assert.deepEqual(await look(), [true, []])
  await mexericaRelinkClaude(agent, 'gone', file, owner)
})

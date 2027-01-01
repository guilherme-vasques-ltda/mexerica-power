import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { mexericaLinkedRepos, mexericaRelinkClaude } from './mexerica/linked-repos.mjs'

function setup(t) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'mexerica-linked-')))
  const at = (...names) => {
    const folder = join(home, ...names)

    mkdirSync(folder, { recursive: true })

    return folder
  }

  t.after(() => rmSync(home, { recursive: true, force: true }))
  const [root, other, site] = [at('loja'), at('bosque'), at('code', 'site')]
  const file = join(home, 'folders.json')
  const keep = (repos) => writeFileSync(file, JSON.stringify({ folders: [], repos }))

  symlinkSync(site, join(root, 'site'), 'junction')

  return { file, keep, root, other, site, at }
}

const told = async (cwd, file, over = {}) => {
  const params = { cwd, ...over }

  await mexericaLinkedRepos(params, file)

  return params.additionalDirectories
}

test('a session in the project’s folder is told of the folders linked there', async (t) => {
  const { file, keep, root, site } = setup(t)

  keep([{ root, name: 'site', path: site }])
  assert.deepEqual(await told(root, file), [site])
  assert.deepEqual(await told(root, file, { additionalDirectories: ['/x', site] }), ['/x', site])
})

test('a link an Agent made, or another project’s, gives nothing', async (t) => {
  const { file, keep, root, other, site, at } = setup(t)
  const secret = at('private')

  symlinkSync(secret, join(root, 'extra'), 'junction')
  symlinkSync(site, join(other, 'site'), 'junction')
  keep([{ root, name: 'site', path: site }])
  assert.deepEqual(await told(root, file), [site])
  for (const cwd of [other, at('loja', 'sub'), '/nowhere'])
    assert.equal(await told(cwd, file), undefined)
  // The link leads elsewhere now, or is gone.
  keep([{ root, name: 'site', path: secret }])
  assert.equal(await told(root, file), undefined)
  keep([{ root, name: 'nothing', path: site }])
  assert.equal(await told(root, file), undefined)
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
    await mexericaRelinkClaude(agent, 'one', file)

    return [session.needsSignOutRespawn, session.creationParams.additionalDirectories ?? []]
  }

  keep([])
  assert.deepEqual(await look(), [false, []])
  keep([{ root, name: 'site', path: site }])
  session.turnQueue.push({ settled: false })
  assert.deepEqual(await look(), [false, []])
  session.turnQueue.pop()
  assert.deepEqual(await look(), [true, [site]])
  assert.deepEqual(await look(), [false, [site]])
  // Unlinked: the folder is taken back with the next message.
  keep([])
  assert.deepEqual(await look(), [true, []])
  await mexericaRelinkClaude(agent, 'gone', file)
})

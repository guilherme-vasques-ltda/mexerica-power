import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { LocalFileStream } from '../../local-runtime/file-stream.ts'

import {
  folderExistsReply,
  moveFolderReply,
  projectChangesReply,
  projectFolderReply,
} from './folder.ts'

const git =
  process.platform === 'win32' ? 'C:\\Program Files\\Git\\cmd\\git.exe' : '/usr/bin/git'

test('says whether a folder exists, and nothing else', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'folder-check-'))
  const file = path.join(dir, 'note.txt')

  writeFileSync(file, 'x')
  try {
    assert.deepEqual(JSON.parse(await folderExistsReply(dir)), { exists: true })
    assert.deepEqual(JSON.parse(await folderExistsReply(path.join(dir, 'gone'))), {
      exists: false,
    })
    assert.deepEqual(JSON.parse(await folderExistsReply('C:\\work\\gone-from-here')), {
      exists: false,
    })
    assert.deepEqual(JSON.parse(await folderExistsReply(file)), { exists: false })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('refuses a path that is not one absolute folder path', async () => {
  for (const bad of ['relative/dir', 42, null, '/a\0b', `/${'a'.repeat(5000)}`])
    assert.deepEqual(JSON.parse(await folderExistsReply(bad)), { error: 'invalid_path' })
})

test('the device file stream answers a folder check outside its workspace', async () => {
  const workspace = mkdtempSync(path.join(tmpdir(), 'folder-ws-'))
  const project = mkdtempSync(path.join(tmpdir(), 'folder-project-'))
  const ask = (folder: string) => {
    const stream = new LocalFileStream(workspace)

    return new Promise<unknown>((resolve, reject) => {
      stream.addEventListener('open', () =>
        stream.send(JSON.stringify({ action: 'folder', path: folder })),
      )
      stream.addEventListener('message', ({ data }) => resolve(JSON.parse(String(data))))
      stream.addEventListener('close', () => reject(new Error('closed without a result')))
    })
  }

  try {
    assert.deepEqual(await ask(project), { exists: true })
    assert.deepEqual(await ask(path.join(project, 'gone')), { exists: false })
  } finally {
    rmSync(workspace, { recursive: true, force: true })
    rmSync(project, { recursive: true, force: true })
  }
})

test('a project moving here gets the folder this computer resolves, asked by project only', async () => {
  const asked: string[][] = []
  const here = async (teamId: string, projectId: string, folder: string) => {
    asked.push([teamId, projectId, folder])

    return projectId === 'moved' ? null : '/Users/ana/Clientes/loja'
  }
  const request = { action: 'projectFolder', teamId: 't', projectId: 'p', folder: 'Mexerica/loja' }

  assert.deepEqual(JSON.parse(await projectFolderReply(request, here)), {
    project: true,
    path: '/Users/ana/Clientes/loja',
  })
  assert.deepEqual(JSON.parse(await projectFolderReply({ ...request, projectId: 'moved' }, here)), {
    project: true,
    path: null,
  })
  const failing = async () => {
    throw new Error('Invalid id')
  }

  assert.deepEqual(JSON.parse(await projectFolderReply(request, failing)), {
    project: true,
    path: null,
  })
  for (const bad of [
    { ...request, teamId: 1 },
    { ...request, projectId: null },
    { action: 'projectFolder' },
  ])
    assert.deepEqual(JSON.parse(await projectFolderReply(bad, here)), { error: 'invalid_project' })
  assert.deepEqual(JSON.parse(await projectFolderReply(request)), { project: true, path: null })
  assert.deepEqual(asked, [
    ['t', 'p', 'Mexerica/loja'],
    ['t', 'moved', 'Mexerica/loja'],
  ])
})

test('a project manifest resolves by project identity and ignores a caller path', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'project-manifest-'))
  const asked: string[][] = []
  const here = async (teamId: string, projectId: string, folder: string) => {
    asked.push([teamId, projectId, folder])

    return root
  }

  try {
    execFileSync(git, ['-C', root, 'init', '-q'])
    execFileSync(git, ['-C', root, 'config', 'user.name', 'Test'])
    execFileSync(git, ['-C', root, 'config', 'user.email', 'test@example.invalid'])
    writeFileSync(path.join(root, 'base.txt'), 'base')
    execFileSync(git, ['-C', root, 'add', '.'])
    execFileSync(git, ['-C', root, 'commit', '-qm', 'base'])
    const result = JSON.parse(
      await projectChangesReply(
        {
          action: 'projectChanges',
          teamId: 'team',
          projectId: 'project',
          folder: 'Project/home',
          activePath: root,
          path: '/untrusted',
        },
        here,
      ),
    )

    assert.deepEqual(result, { files: [], bytes: 0, skipped: 0 })
    assert.deepEqual(asked, [['team', 'project', 'Project/home']])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('only the folder questions of a move are answered here', async () => {
  assert.equal(moveFolderReply({ action: 'read', path: '/x' }), undefined)
  assert.equal(moveFolderReply({}), undefined)
  assert.deepEqual(JSON.parse((await moveFolderReply({ action: 'folder', path: 'rel' })) ?? ''), {
    error: 'invalid_path',
  })
})

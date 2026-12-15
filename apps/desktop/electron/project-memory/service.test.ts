// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { projectTransport } from '../main/local-runtime/project-transport.ts'

import type { ProjectCommand } from '../../src/mexerica/project-memory/contract.ts'
import type { IpcMainInvokeEvent } from 'electron'

test('native pick to local ACP prompt, isolated from other folders, stale Wiki and other Drive owners', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mexerica-ipc-'))

  t.after(() => rm(root, { recursive: true, force: true }))
  const folder = path.join(root, 'api')

  await mkdir(folder)
  await writeFile(path.join(folder, 'README.md'), '# API\n\nGestão de faturas e relatórios')
  const controller = new AbortController()
  const account = { userId: 'owner', api: 'https://test', signal: controller.signal }
  let withdrawn = false
  const requests: string[] = []

  t.mock.module('electron', { namedExports: { app: { getPath: () => root } } })
  t.mock.module('../account-request.ts', {
    namedExports: { stillCurrent: () => controller.signal.throwIfAborted() },
  })
  t.mock.module('../main/dialogs.ts', { namedExports: { pickPaths: async () => [folder] } })
  t.mock.module('../agent/http.ts', {
    namedExports: {
      agentAccount: async () => account,
      callJson: async (
        method: string,
        url: string,
        _body: unknown,
        _timeout: number,
        context: unknown,
      ) => {
        requests.push(`${method} ${url}`)
        assert.equal(context, account)
        if (url.endsWith('/wiki-id?version=wiki')) {
          if (withdrawn) throw new Error('not found')

          return { id: 'wiki-id', scope: 'team', content: 'Faturas fecham em dezembro', version: 4 }
        }

        return {
          id: 'mine',
          scope: 'personal',
          ownerId: withdrawn ? 'other' : 'owner',
          content: 'Faturas azuis',
          version: 2,
        }
      },
    },
  })
  const { projectMemoryChannels, projectPromptMemory } = await import('./service.ts')
  const command = (cmd: ProjectCommand) =>
    projectMemoryChannels['mexerica:projectMemory']({} as IpcMainInvokeEvent, 'team', cmd)
  const pick = await command({ kind: 'pick' })
  const { projects } = await command({
    kind: 'save',
    project: {
      folders: pick.picked!,
      enabled: true,
      name: 'Titanos',
      id: '',
      revision: '',
      personalId: 'mine',
      wikiId: 'wiki-id',
      note: 'PostgreSQL',
    },
  })
  const project = projects[0]

  await command({
    kind: 'remember',
    id: project.id,
    revision: project.revision,
    sessionId: 'old',
    messageId: 'reply',
    text: 'Faturas têm histórico',
  })
  const query = 'Como gerar faturas?'
  const input = { userId: 'owner', teamId: 'team', sessionId: 'new', path: folder, query }

  assert.equal(await projectPromptMemory({ ...input, userId: 'other' }), undefined)
  assert.equal(await projectPromptMemory({ ...input, path: root }), undefined)
  assert.equal(requests.length, 0)
  const outgoing = await new Promise<string>((resolve) => {
    const send = projectTransport(
      {
        readyState: 1,
        send: (data) => {
          if (typeof data !== 'string') throw new TypeError('Expected text transport')
          resolve(data)
        },
        close: () => {},
        addEventListener: () => {},
      },
      () => true,
      { userId: () => account.userId, read: projectPromptMemory },
    )

    send(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'session/prompt',
        params: {
          sessionId: 'inner',
          _meta: {
            'ai.mexerica/projectMemory': {
              ...input,
              typedLength: query.length,
              expiresAt: Date.now() + 10000,
            },
            'dev.openab/sessionMeta': { 'dev.openab/workingDir': folder },
          },
          prompt: [{ type: 'text', text: query }],
        },
      }),
    )
  })
  const frame = JSON.parse(outgoing) as { params: { prompt: { text: string }[] } }
  const block = frame.params.prompt[0].text

  assert.equal(frame.params.prompt.at(-1)?.text, query)
  for (const term of ['PostgreSQL', 'Titanos', 'dezembro', 'azuis', 'histórico', 'Gestão'])
    assert.ok(block.includes(term), term)
  assert.deepEqual(requests.sort(), [
    'GET /agent/teams/team/drive/documents/mine',
    'GET /agent/teams/team/drive/documents/wiki-id?version=wiki',
  ])
  const dir = path.join(root, 'project-memory')

  assert.doesNotMatch(
    await readFile(path.join(dir, (await readdir(dir))[0]), 'utf8'),
    /dezembro|azuis/,
  )
  withdrawn = true
  const reduced = await projectPromptMemory(input)

  assert.ok(reduced)
  assert.doesNotMatch(reduced, /azuis|dezembro/)
  assert.match(reduced, /histórico/)
})

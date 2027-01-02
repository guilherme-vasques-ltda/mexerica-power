// Test the coordinator and the actual destination program without a paid computer or object store.
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, spyOn, test } from 'bun:test'

import * as runtime from '@/lib/claude-code-preview/runtime-file'
import { RUNTIME_FILE_PROGRAM } from '@/lib/claude-code-preview/runtime-file-program'
import * as transfers from '@/lib/file-transfer/service'
import { mongoProjectStore } from '@/mexerica/projects/store'

import { carryProjectChanges } from './project-changes'

test('a selected project file arrives intact beside a deletion note, failures do not replace the original', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mexerica-package-'))
  const data = new Map<string, ArrayBuffer>()
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const key = new URL(request.url).pathname

      if (request.method === 'PUT') {
        data.set(key, await request.arrayBuffer())

        return new Response('ok')
      }

      return new Response(data.get(key))
    },
  })
  const userId = 'owner'
  const runtimeId = 'local_owner_source'
  const sessionId = 'conversation'
  const text = 'selected'
  const sha256 = createHash('sha256').update(text).digest('hex')
  const file = { path: 'draft.txt', size: text.length, status: 'modified' as const, sha256 }
  const removed = { path: 'old.txt', size: 0, status: 'deleted' as const }
  const input = {
    conversation: {
      teamId: '123456789012345678901234',
      sessionId,
      runtimeId,
      mexericaProjectId: 'store',
      workspace: { kind: 'folder' as const, path: '/source', runtimeId },
    },
    userId,
    targetRuntimeId: 'local_owner_dest',
    selectedFiles: [file, removed],
  }
  const spies: { mockRestore: () => void }[] = []

  function track<T extends { mockRestore: () => void }>(spy: T) {
    spies.push(spy)

    return spy
  }

  let damaged = false
  let changed = false
  let changeDuringImport = false
  let failWrite = false
  let completed = 0
  let revokeAfterUpload = false
  let imported = 0

  try {
    await writeFile(join(root, file.path), 'original')
    const access = track(spyOn(mongoProjectStore, 'get')).mockResolvedValue({
      createdBy: userId,
      folder: 'store',
    } as never)
    const url = (name: string) => new URL(name, server.url).href

    track(spyOn(transfers, 'createTransfer')).mockImplementation(async () => {
      const groupId = crypto.randomUUID()

      return { groupId, files: [{ uploadUrl: url(groupId) }] } as never
    })
    track(spyOn(transfers, 'finalizeTransfer')).mockResolvedValue({ status: 'ready' } as never)
    track(spyOn(transfers, 'resolveDownloads')).mockImplementation(
      async (_scope, id) => ({ files: [{ downloadUrl: url(id) }] }) as never,
    )
    track(spyOn(runtime, 'readLocalFile')).mockImplementation(async (_team, actor, source, raw) => {
      expect(actor).toBe(userId)
      expect(source).toBe(runtimeId)
      const request = JSON.parse(raw)

      if (request.action === 'projectChanges')
        return JSON.stringify({
          files: [
            changed ? { ...file, size: 18 } : file,
            removed,
            { ...file, path: 'not-selected' },
          ],
          bytes: 16,
          skipped: 0,
        })
      expect(request.path).toBe(file.path)
      await fetch(request.url, { method: 'PUT', body: damaged ? 'tampered' : text })

      if (revokeAfterUpload) access.mockResolvedValue(null as never)

      return JSON.stringify(file)
    })
    track(spyOn(runtime, 'importProjectPackageFile')).mockImplementation(async (entry) => {
      imported++
      expect(entry.runtimeId).toBe(input.targetRuntimeId)
      if (failWrite) throw new Error('Destination disconnected')
      if (entry.destination.endsWith('/manifest.json')) completed++
      else if (changeDuringImport) changed = true
      const params = {
        ...entry,
        action: 'import',
        path: 'imported/' + sessionId + '/' + entry.destination,
        workspace: root,
      }
      const child = Bun.spawn([process.execPath, '-e', RUNTIME_FILE_PROGRAM], {
        stdin: new Blob([JSON.stringify(params)]),
        stdout: 'pipe',
        stderr: 'pipe',
      })
      const reply = await new Response(child.stdout).json()

      if (
        typeof reply !== 'object' ||
        reply === null ||
        !('imported' in reply) ||
        reply.imported !== true
      )
        throw new Error('Destination rejected package')
    })
    await expect(
      carryProjectChanges({ ...input, selectedFiles: [{ ...file, size: 19 }] }),
    ).rejects.toThrow()
    expect(data.size).toBe(0)
    const receipt = await carryProjectChanges(input)
    const folder = join(root, receipt.path)

    expect(await readFile(join(folder, 'files', file.path), 'utf8')).toBe(text)
    expect(
      JSON.parse(await readFile(join(folder, 'manifest.json'), 'utf8')).projectChanges,
    ).toEqual([file, removed])
    expect(await Bun.file(join(folder, 'files', 'not-selected')).exists()).toBe(false)
    expect(await Bun.file(join(folder, 'files', 'old.txt')).exists()).toBe(false)
    damaged = true
    await expect(carryProjectChanges(input)).rejects.toThrow('Destination rejected package')
    damaged = false
    changeDuringImport = true
    await expect(carryProjectChanges(input)).rejects.toThrow('changed')
    changeDuringImport = false
    changed = false
    failWrite = true
    await expect(carryProjectChanges(input)).rejects.toThrow('disconnected')
    expect(completed).toBe(1)
    failWrite = false
    const retry = await carryProjectChanges(input)

    expect(retry.path).not.toBe(receipt.path)
    expect(completed).toBe(2)
    expect(await readFile(join(folder, 'files', file.path), 'utf8')).toBe(text)
    revokeAfterUpload = true
    const before = imported

    await expect(carryProjectChanges(input)).rejects.toThrow('unavailable')
    expect(imported).toBe(before)
    await expect(carryProjectChanges(input)).rejects.toThrow()
    expect(await readFile(join(root, file.path), 'utf8')).toBe('original')
  } finally {
    for (const spy of spies) spy.mockRestore()
    await server.stop(true)
    await rm(root, { recursive: true, force: true })
  }
}, 20000)

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test } from 'bun:test'

import { parseRuntimeFile } from './runtime-file-codec'
import {
  MANIFEST_MAX_FILE_BYTES,
  RUNTIME_FILE_LIMIT,
  RUNTIME_FILE_OUTPUT_MAX,
  RUNTIME_FILE_PROGRAM,
} from './runtime-file-program'

// This case opens a separate Node process for each import attempt.
test(
  'Bot import writes verified bytes, retries safely and refuses another session or symlink destination',
  verifyBotImport,
  30_000,
)

async function verifyBotImport() {
  const root = await mkdtemp(join(tmpdir(), 'runtime-import-'))
  const bytes = Buffer.from('a synthetic report')
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const run = (path: string, patch: Record<string, unknown> = {}) =>
    JSON.parse(
      execFileSync(
        // eslint-disable-next-line sonarjs/no-os-command-from-path -- Runs the installed Node interpreter against synthetic temporary files, without a shell.
        'node',
        [
          '--input-type=module',
          '-e',
          `globalThis.fetch = async () => new Response(Buffer.from(${JSON.stringify(bytes.toString('base64'))}, 'base64'));\n${RUNTIME_FILE_PROGRAM}`,
        ],
        {
          input: JSON.stringify({
            action: 'import',
            workspace: root,
            sessionId: 'bot-one',
            path,
            url: 'https://fixture.invalid/file',
            size: bytes.length,
            sha256,
            ...patch,
          }),
          encoding: 'utf8',
          timeout: 15_000,
        },
      ),
    )

  try {
    expect(run('imported/bot-one/notes/report.md')).toEqual({
      imported: true,
      size: bytes.length,
      sha256,
    })
    expect(await readFile(join(root, 'imported/bot-one/notes/report.md'), 'utf8')).toBe(
      'a synthetic report',
    )
    expect(run('imported/bot-one/notes/report.md').imported).toBe(true)
    expect(run('imported/bot-two/leak.md').error).toBe('forbidden_path')
    expect(run('imported/bot-one/wrong.md', { sha256: '0'.repeat(64) }).error).toBeDefined()
    expect(run('imported/bot-one/oversized.md', { size: 1 }).error).toBeDefined()
    await writeFile(join(root, 'imported/bot-one/notes/report.md'), 'changed by the owner')
    expect(run('imported/bot-one/notes/report.md').error).toBeDefined()
    expect(await readFile(join(root, 'imported/bot-one/notes/report.md'), 'utf8')).toBe(
      'changed by the owner',
    )
    await symlink(root, join(root, 'imported/bot-one/escape'))
    expect(run('imported/bot-one/escape/outside.md').error).toBe('forbidden_path')
    const emptyHash = createHash('sha256').update('').digest('hex')

    expect(run('imported/bot-one/empty', { size: 0, sha256: emptyHash }).imported).toBe(true)
    expect(await readFile(join(root, 'imported/bot-one/empty'))).toHaveLength(0)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test('the cloud panel runner reads JSON params and returns exact binary bytes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'runtime-file-'))

  try {
    const bytes = Buffer.from([0, 255, 10, 128])

    await writeFile(join(root, 'image.bin'), bytes)
    await writeFile(join(root, 'runner.mjs'), RUNTIME_FILE_PROGRAM)
    await writeFile(
      join(root, 'params.json'),
      JSON.stringify({ path: 'image.bin', workspace: root }),
    )
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- Executes the fixture with the installed Node interpreter, without a shell.
    const output = execFileSync('node', [join(root, 'runner.mjs'), root], {
      env: { PATH: process.env.PATH },
      encoding: 'utf8',
      timeout: 5000,
    })

    expect(JSON.parse(output)).toEqual({
      name: 'image.bin',
      size: 4,
      data: bytes.toString('base64'),
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a file at the preview limit is read whole within the job output limit, one byte more is refused', async () => {
  const root = await mkdtemp(join(tmpdir(), 'runtime-limit-'))
  const run = (name: string) =>
    execFileSync(
      // eslint-disable-next-line sonarjs/no-os-command-from-path -- Runs the installed Node interpreter against synthetic temporary files, without a shell.
      'node',
      ['--input-type=module', '-e', RUNTIME_FILE_PROGRAM],
      {
        input: JSON.stringify({ path: name, workspace: root }),
        encoding: 'utf8',
        timeout: 10_000,
      },
    )

  try {
    await writeFile(join(root, 'at-limit.html'), Buffer.alloc(RUNTIME_FILE_LIMIT, 97))
    await writeFile(join(root, 'over.html'), Buffer.alloc(RUNTIME_FILE_LIMIT + 1, 97))
    const output = run('at-limit.html')

    expect(output.length).toBeLessThan(RUNTIME_FILE_OUTPUT_MAX)
    expect(parseRuntimeFile(output).size).toBe(RUNTIME_FILE_LIMIT)
    expect(JSON.parse(run('over.html'))).toEqual({ error: 'file_too_large' })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('directory browsing stays inside the workspace and omits symlinks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'runtime-directory-'))
  const outside = await mkdtemp(join(tmpdir(), 'runtime-outside-'))

  try {
    await writeFile(join(outside, 'secret'), 'private')
    await mkdir(join(root, 'folder'))
    await writeFile(join(root, 'file.txt'), 'hello')
    await symlink(outside, join(root, 'escape'))
    const list = (path: string) =>
      JSON.parse(
        // eslint-disable-next-line sonarjs/no-os-command-from-path -- Uses the installed Node interpreter without a shell.
        execFileSync('node', ['--input-type=module', '-e', RUNTIME_FILE_PROGRAM], {
          input: JSON.stringify({ path, workspace: root, action: 'list' }),
          encoding: 'utf8',
          timeout: 5000,
        }),
      )

    expect(list('/workspace')).toEqual({
      entries: [
        { name: 'folder', kind: 'directory' },
        { name: 'file.txt', kind: 'file' },
      ],
      truncated: false,
    })
    expect(list('folder')).toEqual({ entries: [], truncated: false })
    expect(list('escape')).toEqual({ error: 'forbidden_path' })
    expect(list(outside)).toEqual({ error: 'forbidden_path' })
    expect(list('..')).toEqual({ error: 'forbidden_path' })
    expect(list('file.txt')).toEqual({ error: 'not_a_directory' })
    for (let i = 0; i < 501; i++) await writeFile(join(root, 'folder', String(i)), '')
    expect(list('folder').entries).toHaveLength(500)
    expect(list('folder').truncated).toBe(true)
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  }
})

test("the conversation owner's session home is readable, except its dot-entries", async () => {
  const root = await mkdtemp(join(tmpdir(), 'runtime-home-'))
  const workspace = join(root, 'workspace')
  const homes = join(root, '.mexerica', 'session-homes')
  const home = join(homes, createHash('sha256').update('s1').digest('hex'))
  const other = join(homes, createHash('sha256').update('s2').digest('hex'))

  try {
    await mkdir(workspace)
    await mkdir(join(home, 'recordings'), { recursive: true })
    await mkdir(join(home, '.aws'))
    await mkdir(other)
    await writeFile(join(home, 'recordings', 'box1.mp4'), 'video')
    await writeFile(join(home, '.aws', 'credentials'), 'secret')
    await writeFile(join(home, '.gitconfig'), 'secret')
    await writeFile(join(other, 'file.txt'), 'theirs')
    const run = (params: Record<string, unknown>) =>
      JSON.parse(
        // eslint-disable-next-line sonarjs/no-os-command-from-path -- Uses the installed Node interpreter without a shell.
        execFileSync('node', ['--input-type=module', '-e', RUNTIME_FILE_PROGRAM], {
          input: JSON.stringify({ workspace, sessionId: 's1', ...params }),
          env: { PATH: process.env.PATH, HOME: root },
          encoding: 'utf8',
          timeout: 5000,
        }),
      )

    expect(run({ path: join(home, 'recordings', 'box1.mp4') })).toEqual({
      name: 'box1.mp4',
      size: 5,
      data: Buffer.from('video').toString('base64'),
    })
    expect(run({ path: home, action: 'list' })).toEqual({
      entries: [{ name: 'recordings', kind: 'directory' }],
      truncated: false,
    })
    expect(run({ path: join(home, '.aws', 'credentials') })).toEqual({ error: 'forbidden_path' })
    expect(run({ path: join(home, '.gitconfig') })).toEqual({ error: 'forbidden_path' })
    expect(run({ path: join(other, 'file.txt') })).toEqual({ error: 'forbidden_path' })
    expect(run({ path: join(home, 'recordings', 'box1.mp4'), sessionId: undefined })).toEqual({
      error: 'forbidden_path',
    })
    // A non-dot link to a dot-entry is refused by where it resolves.
    await symlink(join(home, '.aws', 'credentials'), join(home, 'creds'))
    expect(run({ path: join(home, 'creds') })).toEqual({ error: 'forbidden_path' })
    // A home that is itself a link is not followed.
    const outside = join(root, 'outside')

    await mkdir(outside)
    await writeFile(join(outside, 'secret'), 'private')
    await rm(home, { recursive: true })
    await symlink(outside, home)
    expect(run({ path: join(home, 'secret') })).toEqual({ error: 'forbidden_path' })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a file too large to preview is sized, then uploaded whole to the given URL', async () => {
  const root = await mkdtemp(join(tmpdir(), 'runtime-upload-'))
  const bytes = Buffer.alloc(800 * 1024, 7)
  let received: Buffer | undefined
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      if (request.method !== 'PUT') return new Response(null, { status: 405 })
      received = Buffer.from(await request.arrayBuffer())

      return new Response(null, { status: 200 })
    },
  })

  try {
    await writeFile(join(root, 'clip.mp4'), bytes)
    // Asynchronous, so the test server can answer the upload meanwhile.
    const run = async (params: Record<string, unknown>) => {
      const child = Bun.spawn(['node', '--input-type=module', '-e', RUNTIME_FILE_PROGRAM], {
        stdin: new Blob([JSON.stringify({ path: 'clip.mp4', workspace: root, ...params })]),
      })

      return JSON.parse(await new Response(child.stdout).text()) as unknown
    }
    const url = `http://127.0.0.1:${String(server.port)}/upload`

    expect(await run({})).toEqual({ error: 'file_too_large' })
    expect(await run({ action: 'stat' })).toEqual({ name: 'clip.mp4', size: bytes.length })
    expect(await run({ action: 'upload', url, size: bytes.length - 1 })).toEqual({
      error: 'file_read_failed',
    })
    expect(received).toBeUndefined()
    // A file that grew after it was sized is refused, not read past the admitted size.
    await writeFile(join(root, 'clip.mp4'), Buffer.concat([bytes, Buffer.alloc(1024)]))
    expect(await run({ action: 'upload', url, size: bytes.length })).toEqual({
      error: 'file_read_failed',
    })
    expect(received).toBeUndefined()
    await writeFile(join(root, 'clip.mp4'), bytes)
    expect(await run({ action: 'upload', url, size: bytes.length })).toEqual({
      name: 'clip.mp4',
      size: bytes.length,
    })
    expect(received?.equals(bytes)).toBe(true)
  } finally {
    await server.stop(true)
    await rm(root, { recursive: true, force: true })
  }
})

// A cloud runtime keeps the secure input card's values under /tmp, outside the workspace.
test('a saved secret under /tmp is read only when the read asks for one', async () => {
  const root = await mkdtemp(join(tmpdir(), 'runtime-secret-workspace-'))
  // eslint-disable-next-line sonarjs/publicly-writable-directories -- The fixed place a cloud runtime keeps them; mkdtemp makes a private directory.
  const dir = await mkdtemp('/tmp/mexerica-secret-')
  // eslint-disable-next-line sonarjs/publicly-writable-directories -- A sibling the program must refuse; mkdtemp makes a private directory.
  const other = await mkdtemp('/tmp/mexerica-attachments-')

  try {
    await mkdir(join(dir, '0'))
    await mkdir(join(other, '0'))
    await writeFile(join(dir, '0', 'NATIONAL_ID'), 'a synthetic value')
    await writeFile(join(other, '0', 'NATIONAL_ID'), 'not a secret')
    const read = (path: string, patch: Record<string, unknown> = {}) =>
      JSON.parse(
        // eslint-disable-next-line sonarjs/no-os-command-from-path -- Uses the installed Node interpreter without a shell.
        execFileSync('node', ['--input-type=module', '-e', RUNTIME_FILE_PROGRAM], {
          input: JSON.stringify({ path, workspace: root, action: 'read', ...patch }),
          env: { PATH: process.env.PATH },
          encoding: 'utf8',
          timeout: 5000,
        }),
      ) as { data?: string; error?: string }
    const saved = join(dir, '0', 'NATIONAL_ID')

    expect(Buffer.from(read(saved, { secret: true }).data ?? '', 'base64').toString()).toBe(
      'a synthetic value',
    )
    // An agent host without the runtime image's workspace directory can have one read too.
    expect(read(saved, { secret: true, workspace: join(root, 'absent') }).data).toBeDefined()
    expect(read(saved, { workspace: join(root, 'absent') }).error).toBe('file_not_found')
    // The file preview never asks for one, so it still cannot leave the workspace.
    expect(read(saved).error).toBe('forbidden_path')
    expect(read(saved, { secret: true, action: 'stat' }).error).toBe('forbidden_path')
    expect(read(join(other, '0', 'NATIONAL_ID'), { secret: true }).error).toBe('forbidden_path')
    expect(read('/etc/hostname', { secret: true }).error).toBe('forbidden_path')
    expect(read(dir, { secret: true, action: 'list' }).error).toBe('forbidden_path')
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(dir, { recursive: true, force: true })
    await rm(other, { recursive: true, force: true })
  }
})

const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')

type ProgramResult = {
  files?: { area: string; path: string; size: number; sha256: string }[]
  count?: number
  bytes?: number
  skipped?: number
  overLimit?: string
  error?: string
  name?: string
  size?: number
  data?: string
}

function runFileProgram(params: Record<string, unknown>, home: string): ProgramResult {
  return JSON.parse(
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- Uses the installed Node interpreter against synthetic temporary files, without a shell.
    execFileSync('node', ['--input-type=module', '-e', RUNTIME_FILE_PROGRAM], {
      input: JSON.stringify(params),
      env: { PATH: process.env.PATH, HOME: home },
      encoding: 'utf8',
      timeout: 60_000,
    }),
  ) as ProgramResult
}

async function homeFixture(prefix: string) {
  const root = await mkdtemp(join(tmpdir(), prefix))
  const workspace = join(root, 'workspace')
  const homes = join(root, '.mexerica', 'session-homes')
  const home = join(homes, sha256('s1'))

  await mkdir(workspace)
  await mkdir(home, { recursive: true })

  return { root, workspace, homes, home }
}

test('manifest lists regular files from home and imported with sizes and sha256', async () => {
  const { root, workspace, home } = await homeFixture('runtime-manifest-')

  try {
    await mkdir(join(home, 'notes'), { recursive: true })
    await mkdir(join(workspace, 'imported', 's1', 'sub'), { recursive: true })
    await writeFile(join(home, 'notes', 'a.txt'), 'hello')
    await writeFile(join(workspace, 'imported', 's1', 'sub', 'b.bin'), Buffer.from([1, 2, 3]))
    const result = runFileProgram({ action: 'manifest', workspace, sessionId: 's1' }, root)

    expect(result).toEqual({
      files: [
        { area: 'home', path: 'notes/a.txt', size: 5, sha256: sha256('hello') },
        { area: 'imported', path: 'sub/b.bin', size: 3, sha256: sha256(Buffer.from([1, 2, 3])) },
      ],
      count: 2,
      bytes: 8,
      skipped: 0,
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('manifest skips dot entries, reserved names, temps and symlinks, counting them as skipped', async () => {
  const { root, workspace, home } = await homeFixture('runtime-manifest-skip-')
  const outside = await mkdtemp(join(tmpdir(), 'runtime-manifest-outside-'))

  try {
    await writeFile(join(outside, 'secret'), 'private')
    await mkdir(join(home, '.aws'), { recursive: true })
    await writeFile(join(home, '.aws', 'credentials'), 'secret')
    await writeFile(join(home, '.gitconfig'), 'secret')
    await writeFile(join(home, 'mexerica-secret-1'), 'secret')
    await writeFile(join(home, 'keep.txt'), 'ok')
    await symlink(join(outside, 'secret'), join(home, 'link-file'))
    await symlink(outside, join(home, 'link-dir'))
    await mkdir(join(workspace, 'imported', 's1', 'dir'), { recursive: true })
    await writeFile(join(workspace, 'imported', 's1', '.mexerica-import-temp'), 'temp')
    await writeFile(join(workspace, 'imported', 's1', 'mexerica-secret-2'), 'secret')
    await writeFile(join(workspace, 'imported', 's1', 'dir', 'keep2.txt'), 'ok2')
    await symlink(outside, join(workspace, 'imported', 's1', 'link'))
    const result = runFileProgram({ action: 'manifest', workspace, sessionId: 's1' }, root)

    expect(result.files).toEqual([
      { area: 'home', path: 'keep.txt', size: 2, sha256: sha256('ok') },
      { area: 'imported', path: 'dir/keep2.txt', size: 3, sha256: sha256('ok2') },
    ])
    expect(result.count).toBe(2)
    expect(result.bytes).toBe(5)
    expect(result.skipped).toBe(8)
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  }
})

test('manifest rejects a session id with path traversal', async () => {
  const { root, workspace } = await homeFixture('runtime-manifest-session-')

  try {
    for (const sessionId of ['../other', 'a/b', '..', '', 's1\\evil', 'a'.repeat(101)]) {
      expect(runFileProgram({ action: 'manifest', workspace, sessionId }, root).error).toBe(
        'invalid_path',
      )
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('manifest returns an empty manifest when both areas are missing', async () => {
  const root = await mkdtemp(join(tmpdir(), 'runtime-manifest-empty-'))

  try {
    const workspace = join(root, 'workspace')

    await mkdir(workspace)
    expect(runFileProgram({ action: 'manifest', workspace, sessionId: 's1' }, root)).toEqual({
      files: [],
      count: 0,
      bytes: 0,
      skipped: 0,
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('manifest stops at each limit with its overLimit reason', async () => {
  const root = await mkdtemp(join(tmpdir(), 'runtime-manifest-limits-'))
  const workspace = join(root, 'workspace')

  try {
    const many = join(workspace, 'imported', 'many')

    await mkdir(many, { recursive: true })
    for (let i = 0; i < 501; i++) await writeFile(join(many, `f${String(i)}`), '')
    expect(runFileProgram({ action: 'manifest', workspace, sessionId: 'many' }, root)).toEqual({
      files: [],
      count: 500,
      bytes: 0,
      skipped: 0,
      overLimit: 'files',
    })

    const big = join(workspace, 'imported', 'big')

    await mkdir(big, { recursive: true })
    await writeFile(join(big, 'large.bin'), '')
    await truncate(join(big, 'large.bin'), MANIFEST_MAX_FILE_BYTES + 1)
    expect(runFileProgram({ action: 'manifest', workspace, sessionId: 'big' }, root)).toEqual({
      files: [],
      count: 0,
      bytes: 0,
      skipped: 0,
      overLimit: 'file_size',
    })

    const total = join(workspace, 'imported', 'total')

    await mkdir(total, { recursive: true })
    for (let i = 0; i < 9; i++) {
      const file = join(total, `part${String(i)}.bin`)

      await writeFile(file, '')
      await truncate(file, MANIFEST_MAX_FILE_BYTES)
    }
    const overTotal = runFileProgram({ action: 'manifest', workspace, sessionId: 'total' }, root)

    expect(overTotal.overLimit).toBe('total')
    expect(overTotal.files).toEqual([])
    expect(overTotal.count).toBe(8)
    expect(overTotal.bytes).toBe(8 * MANIFEST_MAX_FILE_BYTES)

    const longPath = join(workspace, 'imported', 'path')

    await mkdir(join(longPath, ...Array.from({ length: 18 }, () => 'a'.repeat(60))), {
      recursive: true,
    })
    await writeFile(join(longPath, ...Array.from({ length: 18 }, () => 'a'.repeat(60)), 'x'), 'x')
    expect(runFileProgram({ action: 'manifest', workspace, sessionId: 'path' }, root)).toEqual({
      files: [],
      count: 0,
      bytes: 0,
      skipped: 0,
      overLimit: 'path',
    })

    const deepPath = join(workspace, 'imported', 'deep')

    await mkdir(join(deepPath, ...Array.from({ length: 33 }, () => 'd')), { recursive: true })
    await writeFile(join(deepPath, ...Array.from({ length: 33 }, () => 'd'), 'x'), 'x')
    expect(runFileProgram({ action: 'manifest', workspace, sessionId: 'deep' }, root)).toEqual({
      files: [],
      count: 0,
      bytes: 0,
      skipped: 0,
      overLimit: 'path',
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}, 60_000)

test('a 500-file manifest with long paths stays under the job output limit', async () => {
  const root = await mkdtemp(join(tmpdir(), 'runtime-manifest-size-'))
  const workspace = join(root, 'workspace')

  try {
    const base = join(
      workspace,
      'imported',
      'long',
      ...Array.from({ length: 8 }, () => 'a'.repeat(120)),
    )

    await mkdir(base, { recursive: true })
    for (let i = 0; i < 500; i++)
      await writeFile(join(base, `f${String(i).padStart(3, '0')}-${'x'.repeat(40)}.txt`), '')
    const output = execFileSync(
      // eslint-disable-next-line sonarjs/no-os-command-from-path -- Uses the installed Node interpreter against synthetic temporary files, without a shell.
      'node',
      ['--input-type=module', '-e', RUNTIME_FILE_PROGRAM],
      {
        input: JSON.stringify({ action: 'manifest', workspace, sessionId: 'long' }),
        env: { PATH: process.env.PATH, HOME: root },
        encoding: 'utf8',
        timeout: 60_000,
      },
    )
    const result = JSON.parse(output) as ProgramResult

    expect(output.length).toBeLessThan(RUNTIME_FILE_OUTPUT_MAX)
    expect(result.count).toBe(500)
    expect(result.files).toHaveLength(500)
    expect(result.files?.[0]?.path.length ?? 0).toBeGreaterThan(900)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('stat and upload address a relative path inside the session home with area home', async () => {
  const { root, workspace, home } = await homeFixture('runtime-area-home-')
  const outside = await mkdtemp(join(tmpdir(), 'runtime-area-outside-'))
  const bytes = Buffer.from('video')
  let received: Buffer | undefined
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      if (request.method !== 'PUT') return new Response(null, { status: 405 })
      received = Buffer.from(await request.arrayBuffer())

      return new Response(null, { status: 200 })
    },
  })

  try {
    await writeFile(join(outside, 'secret'), 'private')
    await mkdir(join(home, 'recordings'), { recursive: true })
    await mkdir(join(home, '.aws'), { recursive: true })
    await writeFile(join(home, 'recordings', 'box1.mp4'), bytes)
    await writeFile(join(home, '.aws', 'credentials'), 'secret')
    await symlink(join(outside, 'secret'), join(home, 'link'))
    await symlink(outside, join(home, 'linkdir'))
    await symlink(join(home, 'recordings', 'box1.mp4'), join(home, 'inside-link'))
    const base = { workspace, sessionId: 's1', area: 'home' }

    expect(runFileProgram({ ...base, action: 'stat', path: 'recordings/box1.mp4' }, root)).toEqual({
      name: 'box1.mp4',
      size: bytes.length,
    })

    const child = Bun.spawn(['node', '--input-type=module', '-e', RUNTIME_FILE_PROGRAM], {
      stdin: new Blob([
        JSON.stringify({
          ...base,
          action: 'upload',
          path: 'recordings/box1.mp4',
          url: `http://127.0.0.1:${String(server.port)}/upload`,
          size: bytes.length,
        }),
      ]),
      env: { PATH: process.env.PATH ?? '', HOME: root },
    })

    expect(JSON.parse(await new Response(child.stdout).text())).toEqual({
      name: 'box1.mp4',
      size: bytes.length,
    })
    expect(received?.equals(bytes)).toBe(true)

    for (const path of [
      '../outside',
      '/etc/passwd',
      'recordings/../box1.mp4',
      './recordings/box1.mp4',
      '.aws/credentials',
      'recordings//box1.mp4',
      'recordings\\box1.mp4',
      'recordings/box1.mp4\u0000',
      '',
    ])
      expect(runFileProgram({ ...base, action: 'stat', path }, root).error).toBe('invalid_path')
    expect(runFileProgram({ ...base, action: 'stat', path: 'recordings' }, root).error).toBe(
      'not_a_file',
    )
    expect(runFileProgram({ ...base, action: 'stat', path: 'link' }, root).error).toBe(
      'forbidden_path',
    )
    expect(runFileProgram({ ...base, action: 'stat', path: 'linkdir/secret' }, root).error).toBe(
      'forbidden_path',
    )
    expect(runFileProgram({ ...base, action: 'stat', path: 'inside-link' }, root).error).toBe(
      'forbidden_path',
    )
    expect(
      runFileProgram({ ...base, sessionId: 'missing', action: 'stat', path: 'box.mp4' }, root)
        .error,
    ).toBe('forbidden_path')
    expect(
      runFileProgram({ ...base, area: 'imported', action: 'stat', path: 'box.mp4' }, root).error,
    ).toBe('invalid_path')
    expect(
      runFileProgram({ ...base, action: 'read', path: 'recordings/box1.mp4' }, root).error,
    ).toBe('invalid_path')
  } finally {
    await server.stop(true)
    await rm(root, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  }
})

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { spawnSync } from 'node:child_process'
import { access, mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { expect, test } from 'bun:test'

import type { AddressInfo } from 'node:net'

const program = fileURLToPath(new URL('./attachment-job.mjs', import.meta.url))
const weekAndADayAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000)
const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  )

test('a cloud run expires week-old secrets in the shared /tmp, never other attachments', async () => {
  const tag = crypto.randomUUID()
  const oldSecret = join('/tmp', `mexerica-secret-${tag}`)
  const oldAttachment = join('/tmp', `mexerica-attachments-${tag}`)
  const run = await mkdtemp(join('/tmp', 'attachment-job-run-'))
  const value = Buffer.from('sk-test-value')
  let written: string | undefined

  await mkdir(oldSecret)
  await mkdir(oldAttachment)
  await utimes(oldSecret, weekAndADayAgo, weekAndADayAgo)
  await utimes(oldAttachment, weekAndADayAgo, weekAndADayAgo)
  await writeFile(
    join(run, 'params.json'),
    JSON.stringify({
      secret: true,
      files: [
        {
          name: 'OPENAI_API_KEY',
          url: `data:application/octet-stream;base64,${value.toString('base64')}`,
          size: value.length,
        },
      ],
    }),
  )
  try {
    // As the runtime's panel job runs it: argv[2] is the run directory.
    const result = spawnSync(process.execPath, [program, run], { encoding: 'utf8' })
    const { paths } = JSON.parse(result.stdout) as { paths: string[] }

    written = paths[0]
    expect(written).toMatch(/^\/tmp\/mexerica-secret-[^/]+\/0\/OPENAI_API_KEY$/)
    expect((await stat(written!)).mode & 0o777).toBe(0o600)
    expect((await stat(dirname(dirname(written!)))).mode & 0o777).toBe(0o700)
    expect(await exists(oldSecret)).toBe(false)
    expect(await exists(oldAttachment)).toBe(true)
  } finally {
    await Promise.all(
      [oldSecret, oldAttachment, run, ...(written ? [dirname(dirname(written))] : [])].map((path) =>
        rm(path, { recursive: true, force: true }),
      ),
    )
  }
})

// One request per step: a status, a connection dropped before or during the body, or the file.
const download = async (steps: (number | 'drop' | 'truncate' | 'file')[]) => {
  const workspace = await mkdtemp(join(tmpdir(), 'attachment-job-download-'))
  let requests = 0
  // The job waits 31 seconds in all between tries; here it waits a hundredth of that.
  const hurry = join(workspace, 'hurry.cjs')

  await writeFile(
    hurry,
    `const timers = require('node:timers/promises')
    const real = timers.setTimeout
    timers.setTimeout = (ms, value, options) => real(ms / 100, value, options)`,
  )
  const server = createServer((request, response) => {
    const step = steps[Math.min(requests++, steps.length - 1)]!

    if (step === 'drop') request.socket.destroy()
    else if (step === 'truncate') {
      response.writeHead(200, { 'content-length': 5 })
      response.write('no', () => response.destroy())
    } else if (step === 'file') response.end('notes')
    else response.writeHead(step).end()
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const { port } = server.address() as AddressInfo
    const child = Bun.spawn(
      [
        process.execPath,
        '--preload',
        hurry,
        program,
        '--local-root',
        join(workspace, '.mexerica-attachments'),
      ],
      {
        stdin: new Blob([
          JSON.stringify({
            files: [{ name: 'notes.txt', size: 5, url: `http://127.0.0.1:${port}/one` }],
          }),
        ]),
      },
    )
    const output = JSON.parse(await new Response(child.stdout).text()) as {
      paths?: string[]
      error?: string
    }
    const saved = output.paths && (await readFile(output.paths[0]!, 'utf8'))

    return { ...output, saved, requests }
  } finally {
    server.closeAllConnections()
    server.close()
    await rm(workspace, { recursive: true, force: true })
  }
}

test('a brief gateway error or dropped connection is retried', async () => {
  const results = await Promise.all(
    ([502, 503, 504, 'drop', 'truncate'] as const).map((step) => download([step, 'file'])),
  )

  for (const { saved, requests } of results)
    expect({ saved, requests }).toEqual({ saved: 'notes', requests: 2 })
})

test('a lasting error is reported, and a refusal is not retried', async () => {
  const [down, refused] = await Promise.all([download([503]), download([403])])

  expect(down).toMatchObject({ error: 'the download link answered HTTP 503', requests: 6 })
  expect(refused).toMatchObject({ error: 'the download link answered HTTP 403', requests: 1 })
})

test('the same file keeps its path on a retry, and one the agent changed is never replaced', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'attachment-job-again-'))
  const server = Bun.serve({ port: 0, fetch: () => new Response('notes') })
  const save = async (signature: string) => {
    const child = Bun.spawn(
      [process.execPath, program, '--local-root', join(workspace, '.mexerica-attachments')],
      {
        stdin: new Blob([
          JSON.stringify({
            files: [
              { name: 'notes.txt', size: 5, url: `${server.url.href}one?signature=${signature}` },
            ],
          }),
        ]),
      },
    )
    const { paths } = JSON.parse(await new Response(child.stdout).text()) as { paths: string[] }

    return paths[0]!
  }

  try {
    const first = await save('a')

    expect(await save('b')).toBe(first)
    await writeFile(first, 'edits')
    const fresh = await save('c')

    expect(fresh).not.toBe(first)
    expect(await readFile(first, 'utf8')).toBe('edits')
    expect(await readFile(fresh, 'utf8')).toBe('notes')
  } finally {
    await server.stop(true)
    await rm(workspace, { recursive: true, force: true })
  }
})

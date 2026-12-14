import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'

import { createReader } from './reader.mjs'
import { workspaceRead } from './workspace-read.ts'

function nativeReader() {
  if (process.platform === 'linux') return
  const [file, hash] = process.argv.slice(2)
  const name = process.platform === 'darwin' ? 'mac-read.node' : 'win-read.node'
  const stat = lstatSync(file)

  if (
    !stat.isFile() ||
    stat.nlink !== 1 ||
    stat.size > 2 ** 22 ||
    path.basename(file) !== name ||
    realpathSync(file) !== file ||
    createHash('sha256').update(readFileSync(file)).digest('hex') !== hash
  )
    throw new Error('Invalid native reader')
  const binding = { exports: {} }

  process.dlopen(binding, file)
  process.permission.drop('addons')
  process.permission.drop('fs.read')

  return binding.exports
}

const native = nativeReader()

if (
  !process.permission ||
  process.permission.has('child') ||
  process.permission.has('worker') ||
  process.permission.has('fs.write') ||
  process.permission.has('fs.read', path.parse(process.execPath).root) ||
  process.permission.has('addons')
)
  throw new Error('Invalid workspace permissions')

async function inspect({ root, name, args }) {
  const load = () => workspaceRead(root, name, args, native)

  if (name === 'grep') return load()
  const cwd = path.resolve('/view')
  const directories = new Set([cwd])
  const tools = createReader({
    cwd,
    read: {
      access(file) {
        if (file !== path.join(cwd, 'document')) throw new Error('Invalid request')
      },
      readFile: async () => Buffer.from(await load()),
    },
    ls: {
      exists: (dir) => dir === cwd,
      stat: (file) => ({ isDirectory: () => directories.has(file) }),
      async readdir() {
        const rows = (await load()).split('\n').filter(Boolean)

        return rows.map((row) => {
          if (!row.endsWith('/')) return row
          const entry = row.slice(0, -1)

          directories.add(path.join(cwd, entry))

          return entry
        })
      },
    },
    find: {
      exists: (dir) => dir === cwd,
      async glob() {
        return (await load())
          .split('\n')
          .filter(Boolean)
          .map((entry) => path.join(cwd, entry))
      },
    },
  })
  const input =
    name === 'read' ? { path: 'document' } : name === 'find' ? { pattern: args.pattern } : {}
  const result = await tools[name].execute('inspection', input)
  const [part] = result.content

  if (result.isError || result.content.length !== 1 || part.type !== 'text')
    throw new Error('Invalid reader result')

  return part.text
}

process.once('message', async (request) => {
  try {
    process.send({ text: await inspect(request) })
  } catch {
    process.send({ refused: true })
  }
})
process.send({ ready: true })

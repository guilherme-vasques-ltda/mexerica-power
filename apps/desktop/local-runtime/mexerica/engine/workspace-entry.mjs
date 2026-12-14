import path from 'node:path'

import { createReader } from './reader.mjs'
import { workspaceRead } from './workspace-read.ts'

if (
  !process.permission ||
  process.permission.has('child') ||
  process.permission.has('worker') ||
  process.permission.has('fs.write') ||
  process.permission.has('fs.read', '/') ||
  process.permission.has('addons')
)
  throw new Error('Invalid workspace permissions')

async function inspect({ root, name, args }) {
  const load = () => workspaceRead(root, name, args)

  if (name === 'grep') return load()
  const cwd = '/view'
  const directories = new Set([cwd])
  const tools = createReader({
    cwd,
    read: {
      access(file) {
        if (file !== '/view/document') throw new Error('Invalid request')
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

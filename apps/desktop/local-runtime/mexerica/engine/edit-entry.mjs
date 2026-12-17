import path from 'node:path'

import { createEditTool } from './node_modules/@earendil-works/pi-coding-agent/dist/core/tools/edit.js'
import { createWriteTool } from './node_modules/@earendil-works/pi-coding-agent/dist/core/tools/write.js'

const limit = 32 * 1024
const cwd = path.resolve(path.sep, 'virtual')
const filename = 'content.txt'
const target = path.join(cwd, filename)
const refused = { refused: true }

function isText(value) {
  return typeof value === 'string' && Buffer.byteLength(value) <= limit && value.isWellFormed()
}

function hasKeys(value, keys) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  )
}

async function calculate(request) {
  if (!process.permission || process.env.PI_OFFLINE !== '1') return refused
  if (!hasKeys(request, ['operation', 'before', 'input'])) return refused

  const { operation, before, input } = request

  if (before !== null && !isText(before)) return refused

  let text
  const writeFile = (file, value) => {
    if (file !== target || !isText(value)) throw new Error()
    text = value
  }

  if (operation === 'edit') {
    if (before === null || !hasKeys(input, ['oldText', 'newText'])) return refused

    const { oldText, newText } = input

    if (!isText(oldText) || !isText(newText)) return refused

    const access = (file) => {
      if (file !== target) throw new Error()
    }
    const tool = createEditTool(cwd, {
      operations: {
        access,
        readFile(file) {
          access(file)
          return Buffer.from(before)
        },
        writeFile,
      },
    })
    await tool.execute('edit', { path: filename, edits: [{ oldText, newText }] })
  } else if (operation === 'write') {
    if (!hasKeys(input, ['content']) || !isText(input.content)) return refused

    const tool = createWriteTool(cwd, {
      operations: {
        mkdir(dir) {
          if (dir !== cwd) throw new Error()
        },
        writeFile,
      },
    })
    await tool.execute('write', { path: filename, content: input.content })
  }

  return text === undefined ? refused : { text }
}

if (process.send) {
  process.once('message', async (request) => {
    const response = await calculate(request).catch(() => refused)

    if (process.connected)
      process.send(response, () => {
        if (process.connected) process.disconnect()
      })
  })
}

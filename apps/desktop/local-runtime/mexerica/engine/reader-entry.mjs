import path from 'node:path'

import { createFindTool } from './node_modules/@earendil-works/pi-coding-agent/dist/core/tools/find.js'
import { createLsTool } from './node_modules/@earendil-works/pi-coding-agent/dist/core/tools/ls.js'
import { createReadTool } from './node_modules/@earendil-works/pi-coding-agent/dist/core/tools/read.js'

function bindOperations(operations, required, optional = []) {
  const bound = {}

  for (const name of [...required, ...optional]) {
    const operation = operations?.[name]

    if (operation === undefined && optional.includes(name)) continue
    if (typeof operation !== 'function') throw new TypeError(`Missing reader operation: ${name}`)
    bound[name] = operation.bind(operations)
  }

  return bound
}

export function createReader({ cwd, read, ls, find } = {}) {
  if (process.env.PI_OFFLINE !== '1') throw new Error('The Engine reader requires PI_OFFLINE=1')
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd))
    throw new TypeError('The Engine reader requires an absolute cwd')

  return {
    read: createReadTool(cwd, {
      operations: bindOperations(
        read,
        ['access', 'readFile'],
        ['createReadStream', 'detectImageMimeType'],
      ),
    }),
    ls: createLsTool(cwd, { operations: bindOperations(ls, ['exists', 'stat', 'readdir']) }),
    find: createFindTool(cwd, { operations: bindOperations(find, ['exists', 'glob']) }),
  }
}

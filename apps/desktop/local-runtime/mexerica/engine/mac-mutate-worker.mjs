import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'

const [file, digest] = process.argv.slice(2)
const stat = lstatSync(file)

if (
  !process.permission ||
  process.permission.has('child') ||
  process.permission.has('worker') ||
  process.permission.has('fs.read', '/') ||
  process.permission.has('fs.write') ||
  process.env.PI_OFFLINE !== '1' ||
  !stat.isFile() ||
  stat.nlink !== 1 ||
  stat.size > 2 ** 22 ||
  realpathSync(file) !== file ||
  path.basename(file) !== 'mac-mutate.node' ||
  createHash('sha256').update(readFileSync(file)).digest('hex') !== digest
)
  process.exit(1)
const addon = { exports: {} }

process.dlopen(addon, file)
process.permission.drop('addons')
process.permission.drop('fs.read')
if (process.permission.has('addons') || process.permission.has('fs.read', file)) process.exit(1)
process.once('message', ({ root, relative, change }) => {
  let response

  try {
    if (change) {
      addon.exports.apply(root, relative, change.before, change.after)
      response = { ok: true, value: null }
    } else {
      response = { ok: true, value: addon.exports.inspect(root, relative) }
    }
  } catch (error) {
    response = {
      ok: false,
      code:
        error?.code === 'WORKSPACE_MUTATION_REFUSED'
          ? 'WORKSPACE_MUTATION_REFUSED'
          : 'WORKSPACE_MUTATION_OUTCOME_UNKNOWN',
    }
  }
  process.send(response, () => process.disconnect())
})
process.send({ ready: true })

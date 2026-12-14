import { createBashTool } from './node_modules/@earendil-works/pi-coding-agent/dist/core/tools/bash.js'
import { createPowerShellTool } from './node_modules/@earendil-works/pi-coding-agent/dist/core/tools/powershell.js'

const refused = { type: 'refused' }
const maxCommand = 1000
const maxOutput = 128 * 1024
const virtualCwd = '/virtual'

function hasKeys(value, keys) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  )
}

function isolated() {
  const flags = ['--permission', '--input-type=module']
  if (process.platform === 'darwin') delete process.env.__CF_USER_TEXT_ENCODING

  return (
    process.permission !== undefined &&
    process.execArgv.length === flags.length &&
    flags.every((flag, index) => process.execArgv[index] === flag) &&
    (process.versions.electron
      ? process.env.ELECTRON_RUN_AS_NODE === '1' && Object.keys(process.env).length === 2
      : Object.keys(process.env).length === 1) &&
    process.env.PI_OFFLINE === '1'
  )
}

function askHost(plan) {
  return new Promise((resolve, reject) => {
    const onDisconnect = () => reject(new Error())
    process.once('disconnect', onDisconnect)
    process.once('message', (reply) => {
      process.off('disconnect', onDisconnect)
      resolve(reply)
    })
    process.send(plan, (error) => {
      if (error) reject(error)
    })
  })
}

async function calculate(request) {
  if (!isolated() || !request) return refused
  const keys = ['type', 'shell', 'command']
  if (Object.hasOwn(request, 'timeout')) keys.push('timeout')
  const script = Object.hasOwn(request, 'source')
  if (script) keys.push('source', 'scriptHash')
  if (!hasKeys(request, keys)) return refused
  const { type, shell, command, timeout } = request

  if (
    type !== 'plan' ||
    (shell !== 'bash' && shell !== 'powershell') ||
    typeof command !== 'string' ||
    command.length > maxCommand ||
    !command.isWellFormed() ||
    command.includes('\0') ||
    !command.trim() ||
    (Object.hasOwn(request, 'timeout') &&
      (!Number.isFinite(timeout) || timeout <= 0 || timeout > 2147483.647))
  )
    return refused
  if (script) {
    const { source, scriptHash } = request
    if (
      shell !== 'bash' ||
      typeof source !== 'string' ||
      Buffer.byteLength(source) > 1024 ||
      !/^git diff(?: --cached)?(?: -- [\w./-]+)?$/u.test(command) ||
      source.replace(/^#!\/bin\/bash\n/u, '').replace(/\n$/u, '') !== command
    )
      return refused
    const bytes = await crypto.subtle.digest('SHA-256', Buffer.from(source))
    if (Buffer.from(bytes).toString('hex') !== scriptHash) return refused
  }

  let asked = false
  let upstreamTruncated = false
  const factory = shell === 'bash' ? createBashTool : createPowerShellTool
  const tool = factory(virtualCwd, {
    operations: {
      async exec(plannedCommand, cwd, options) {
        if (
          asked ||
          plannedCommand !== command ||
          cwd !== virtualCwd ||
          options.timeout !== timeout
        )
          throw new Error()
        asked = true
        const reply = await askHost({
          type: 'authorize-and-execute',
          shell,
          command: plannedCommand,
          ...(script && { scriptHash: request.scriptHash }),
          ...(timeout === undefined ? {} : { timeout }),
        })
        if (
          !hasKeys(reply, ['type', 'output', 'exitCode', 'truncated']) ||
          reply.type !== 'executed' ||
          typeof reply.output !== 'string' ||
          reply.output.length > maxOutput ||
          Buffer.byteLength(reply.output) > maxOutput ||
          !reply.output.isWellFormed() ||
          !Number.isSafeInteger(reply.exitCode) ||
          reply.exitCode < -2147483648 ||
          reply.exitCode > 4294967295 ||
          typeof reply.truncated !== 'boolean'
        )
          throw new Error()

        upstreamTruncated = reply.truncated
        options.onData(Buffer.from(reply.output))
        return { exitCode: reply.exitCode }
      },
    },
  })

  const result = await tool.execute('terminal', { command, timeout })
  if (!asked) return refused
  return {
    type: 'result',
    text: result.content[0].text,
    exitCode: result.structuredContent.exit_code,
    truncated: upstreamTruncated || result.details?.truncation?.truncated === true,
  }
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

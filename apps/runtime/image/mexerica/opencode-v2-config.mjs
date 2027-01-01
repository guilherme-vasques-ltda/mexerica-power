// Mexerica: OpenCode 2.x support for the compatible provider session.
// 2.x has no --pure, and `debug config --standalone` prints the sources it read instead of
// one merged object: `directory` entries, which are folders and are never read here, and
// `document` entries, each carrying the configuration already normalized to the 2.x schema.
// This module turns that list into the 1.x shape the compatible provider check reads, and
// refuses a session whose injected denials did not reach the effective configuration.
// Nothing here reads a file, and no error carries configuration content: it holds API keys.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { cmdLaunchOptions, cmdShell } from '../cmd-shell.mjs'

const runFile = promisify(execFile)
const AI_SDK = 'aisdk:'
// The 1.x permission keys that 2.x names differently in its normalized list.
const V2_ACTION = { bash: 'shell' }

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

/** Refusals that say what is wrong; anything else is reported as an unreadable configuration. */
export class OpenCodeConfigRefusal extends Error {}

/** The major version the CLI reports; undefined when it cannot be read. */
export async function openCodeMajor(executable, env, run = runFile) {
  try {
    const cmd = cmdShell(executable, ['--version'])
    const { stdout } = await run(cmd.file, cmd.args, {
      ...cmdLaunchOptions(cmd, env),
      timeout: 10_000,
      windowsHide: true,
    })

    const major = Number(/(\d+)\.\d+\.\d+/u.exec(stdout)?.[1])

    return Number.isNaN(major) ? undefined : major
  } catch {
    return undefined
  }
}

/** True only for a CLI that reports a major version below 2; an unknown version is taken as 2.x. */
export async function openCodeAcceptsPure(executable, env, run = runFile) {
  return (await openCodeMajor(executable, env, run)) < 2
}

function merge(base, next) {
  const merged = { ...base }
  for (const [key, value] of Object.entries(next))
    merged[key] =
      isObject(value) && isObject(base[key])
        ? merge(base[key], value)
        : key === 'permissions' && Array.isArray(value) && Array.isArray(base[key])
          ? [...base[key], ...value]
          : value
  return merged
}

/** The `document` sources of 2.x merged in the order listed, still in the 2.x schema. */
export function openCodeV2Document(sources) {
  if (!Array.isArray(sources)) throw new Error('Unexpected OpenCode 2.x configuration output.')
  let document
  for (const source of sources) {
    if (!isObject(source)) throw new Error('Unexpected OpenCode 2.x configuration source.')
    if (source.type === 'directory') continue
    if (source.type !== 'document' || !isObject(source.info))
      throw new Error('Unexpected OpenCode 2.x configuration source.')
    document = merge(document ?? {}, source.info)
  }
  if (!document) throw new Error('OpenCode 2.x listed no configuration document.')
  if (document.permissions !== undefined && !Array.isArray(document.permissions))
    throw new Error('Unexpected OpenCode 2.x permissions.')
  return document
}

/** A merged 2.x document in the 1.x shape the compatible provider check reads. */
export function openCodeV1Shape(document) {
  const { providers, model, ...rest } = document
  if (providers !== undefined && !isObject(providers))
    throw new Error('Unexpected OpenCode 2.x providers.')
  const provider = {}
  for (const [id, entry] of Object.entries(providers ?? {})) {
    if (!isObject(entry)) throw new Error('Unexpected OpenCode 2.x provider.')
    const { package: pkg, settings, ...kept } = entry
    provider[id] = {
      ...kept,
      // Only an AI SDK package is the npm package 1.x names; any other loader matches nothing.
      npm: typeof pkg === 'string' && pkg.startsWith(AI_SDK) ? pkg.slice(AI_SDK.length) : undefined,
      options: settings,
    }
  }
  return {
    ...rest,
    provider,
    model:
      isObject(model) && typeof model.providerID === 'string' && typeof model.model === 'string'
        ? `${model.providerID}/${model.model}`
        : typeof model === 'string'
          ? model
          : undefined,
  }
}

/** The denials in a 1.x `permission` value, as { action, resource } pairs. */
function injectedDenials(permission) {
  if (permission === 'deny') return [{ action: '*', resource: '*' }]
  if (!isObject(permission)) return []
  return Object.entries(permission).flatMap(([action, rule]) =>
    rule === 'deny'
      ? [{ action, resource: '*' }]
      : isObject(rule)
        ? Object.entries(rule)
            .filter(([, effect]) => effect === 'deny')
            .map(([resource]) => ({ action, resource }))
        : [],
  )
}

const deniedV1 = (permission, { action, resource }) => {
  if (permission === 'deny') return true
  const rule = permission?.[action]
  return resource === '*' && rule === 'deny' ? true : rule?.[resource] === 'deny'
}

// 2.x applies the last rule that matches: the denial must be listed, and no rule after it
// whose action and resource patterns cover it may decide otherwise. `pattern` is OpenCode's
// wildcard (openCodePattern); a rule that is not two patterns is taken as covering it.
const deniedV2 = (permissions, { action, resource }, pattern) => {
  const name = V2_ACTION[action] ?? action
  const rules = Array.isArray(permissions) ? permissions : []
  const at = rules.findLastIndex(
    (rule) => rule?.action === name && rule.resource === resource && rule.effect === 'deny',
  )
  return (
    at >= 0 &&
    !rules
      .slice(at + 1)
      .some(
        (rule) =>
          rule?.effect !== 'deny' &&
          (typeof rule?.action !== 'string' ||
            typeof rule.resource !== 'string' ||
            (pattern(rule.action).test(name) && pattern(rule.resource).test(resource))),
      )
  )
}

/**
 * Throws unless every denial the session injected (OPENCODE_CONFIG_CONTENT, in the 1.x
 * format) is in the effective configuration: `permission` on 1.x, the normalized
 * `permissions` list on 2.x, read with OpenCode's wildcard `pattern`.
 */
export function assertOpenCodeDenials(env, effective, v2, pattern) {
  let injected
  try {
    injected = JSON.parse(env.OPENCODE_CONFIG_CONTENT || '{}')
  } catch {
    throw new Error('Unreadable injected OpenCode configuration.')
  }
  const missing = injectedDenials(injected?.permission).some(
    (denial) =>
      !(v2
        ? deniedV2(effective.permissions, denial, pattern)
        : deniedV1(effective.permission, denial)),
  )
  if (missing)
    throw new OpenCodeConfigRefusal(
      'The effective OpenCode configuration does not carry the permissions of this session. Remove the conflicting permission configuration.',
    )
}

/**
 * The effective configuration, in the 1.x shape, from what `debug config` printed: one merged
 * object on 1.x (--pure), the list of sources on 2.x (--standalone). Throws on any other
 * output, and when the session's denials are not in it.
 */
export function openCodeEffectiveConfig(output, v2, env, pattern) {
  if (!v2) {
    if (!isObject(output)) throw new Error('Unexpected OpenCode configuration output.')
    assertOpenCodeDenials(env, output, false)
    return output
  }
  const document = openCodeV2Document(output)
  assertOpenCodeDenials(env, document, true, pattern)
  return openCodeV1Shape(document)
}

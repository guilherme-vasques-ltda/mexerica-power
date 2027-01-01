// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { nuphosBoxDesktopMcpServers } from './box-desktop-mcp.mjs'
import { nuphosAuthorizeComputerUse } from './computer-use-permission.mjs'
import { nuphosDesktopClaudeEnv } from './claude-session-env.mjs'
import { mexericaKeptFetch } from './mexerica/kept-fetch.mjs'
import {
  mexericaLinkedFolders,
  mexericaLinkedForCodex,
  mexericaLinkedRepos,
  mexericaRelinkClaude,
} from './mexerica/linked-repos.mjs'
import { nuphosReloadSkillPlugins } from './skills-reload.mjs'
import { nuphosLocalSyncSkills } from './skills-sync.mjs'
import { withCodexNoAi, withTerminalKeyTurn } from './terminal-key-turn.mjs'

const CODEX_HANDOFF = /nuphosBridgeMcpServers\(request\.mcpServers( \?\? \[\])?\)/gu

function replaceOnce(source, anchor, replacement) {
  if (source.split(anchor).length !== 2)
    throw new Error(`Desktop adapter patch anchor moved: ${anchor.slice(0, 80)}`)

  return source.replace(anchor, () => replacement)
}

/**
 * Runs after nuphos-runtime's own patch. The image keeps its MCP bridge and
 * skills sync at fixed Linux paths; on a desktop both live beside the adapter,
 * and the bridge runs on Electron's own Node.
 */
/**
 * The MCP bridge beside the adapter. It runs on Electron's own Node because the
 * bridge config passes ELECTRON_RUN_AS_NODE on from the adapter's env.
 */
export function patchDesktopBridge(source) {
  return replaceOnce(
    source,
    "args: ['/opt/nuphos-runtime/mcp-http-bridge.mjs', server.url],",
    "args: [env.NUPHOS_MCP_BRIDGE ?? '/opt/nuphos-runtime/mcp-http-bridge.mjs', server.url],",
  )
}

const SKILLS_SYNC = `${nuphosLocalSyncSkills.toString()}\n${mexericaKeptFetch.toString()}\n`
const LINKED_REPOS = [
  mexericaLinkedFolders,
  mexericaLinkedForCodex,
  mexericaLinkedRepos,
  mexericaRelinkClaude,
].join('\n')

/** Codex names a session by its thread: which conversation each is, as it opens or comes back. */
const THREAD_HOMES = /nuphosThreadHomes\.set\(threadId, [^\r\n]+\)\r?\n/gu
const THREAD_BOTS = 'const mexericaThreadBots = new Map()\n'

/** The import nuphosLocalSyncSkills needs, in place of the image's own sync. */
const importTeamSkills = (source) =>
  replaceOnce(source, 'nuphosSyncRuntimeSkills } from ', 'nuphosOpenTeamSkills } from ')

/**
 * The image's ACP shim, for Grok Build, OpenCode and DeepSeek Harness: the same bridge as the
 * adapters (in its own module), and the desktop's skills sync.
 */
export function patchDesktopShim(source) {
  let patched = replaceOnce(
    importTeamSkills(source),
    'await nuphosSyncRuntimeSkills(message.params)',
    'await nuphosLocalSyncSkills(message.params)',
  )

  // The same `nuphos-desktop` server as Claude's and Codex's, only for the runtime verified with
  // it. Added before the shim reads the list, so its permission rules cover it too.
  patched = replaceOnce(
    patched,
    '    const servers =',
    `    if (provider === 'opencode' && message.params?.mcpServers)
      message = { ...message, params: { ...message.params, mcpServers: nuphosBoxDesktopMcpServers(message.params.mcpServers, context?.env, runtimeEnv) } }
    const servers =`,
  )

  // Appended: a declaration hoists, and the shim's #! line has to stay first.
  return withTerminalKeyTurn(
    `${patched}\n${SKILLS_SYNC}\n${nuphosBoxDesktopMcpServers.toString()}\n`,
  )
}

export function patchDesktopAdapter(source, provider) {
  let patched = importTeamSkills(patchDesktopBridge(source))
  if (!patched.includes('await nuphosSyncRuntimeSkills(params);'))
    throw new Error('Desktop adapter patch anchor moved: skills sync')
  patched = patched.replaceAll(
    'await nuphosSyncRuntimeSkills(params);',
    // Codex keeps for good the folders a session opens with, so it gets these with each turn only.
    `${provider === 'codex' ? '' : 'await mexericaLinkedRepos(params);\n    '}await nuphosLocalSyncSkills(params);`,
  )
  if (provider === 'claude-code') {
    // A Linux Box gives every session a `nuphos-desktop` server on the Box's desktop.
    patched = replaceOnce(
      patched,
      'for (const server of nuphosBridgeMcpServers(params.mcpServers)) {',
      'for (const server of nuphosBoxDesktopMcpServers(nuphosBridgeMcpServers(params.mcpServers), params._meta?.claudeCode?.options?.env, process.env)) {',
    )
    patched = replaceOnce(
      patched,
      'const isolated = nuphosSessionHomeEnv(sessionEnv, runtimeEnv)',
      'const isolated = nuphosDesktopClaudeEnv(nuphosSessionHomeEnv(sessionEnv, runtimeEnv), runtimeEnv)',
    )
    patched = replaceOnce(
      patched,
      '...nuphosSessionHomeEnv(userProvidedOptions?.env),',
      '...nuphosDesktopClaudeEnv(nuphosSessionHomeEnv(userProvidedOptions?.env)),',
    )
    // A turn that changed a team skill (skill_create) shows it in the `/` menu as it
    // ends, not only once the next prompt re-syncs.
    patched = replaceOnce(
      patched,
      'async prompt(params) {\n        if (!params.nuphosSteer) await globalThis.nuphosRefreshSkills?.(this, params);',
      'async prompt(params) {\n        try {\n            await mexericaRelinkClaude(this, params.sessionId);\n            return await this.nuphos_promptTurn(params);\n        } finally {\n            if (!globalThis.mexericaVoiceTurnSessions?.has(params.sessionId)) void globalThis.nuphosRefreshSkills?.(this, params, true);\n        }\n    }\n    async nuphos_promptTurn(params) {\n        if (!params.nuphosSteer && !globalThis.mexericaVoiceTurnSessions?.has(params.sessionId)) await globalThis.nuphosRefreshSkills?.(this, params);',
    )
  }
  if (provider === 'codex') {
    patched = replaceOnce(
      patched,
      'const sessionState = this.getSessionState(params.sessionId);\n    sessionState.currentTurnId = null;',
      'const sessionState = this.getSessionState(params.sessionId);\n    sessionState.additionalDirectories = await mexericaLinkedForCodex(sessionState.cwd, mexericaThreadBots.get(params.sessionId));\n    const mexericaKept = await mexericaLinkedForCodex(sessionState.cwd);\n    sessionState.currentTurnId = null;',
    )
    // A goal goes on by itself with the permissions of the last turn: the project's folder is for
    // the one its person's message started, so it leaves those settings as that turn starts.
    const started = 'activePrompt.currentTurn = turn;\n'

    if (patched.split(started).length !== 3)
      throw new Error('Desktop adapter patch anchor moved: Codex turn start')
    patched = patched.replaceAll(
      started,
      () =>
        `${started}if (sessionState.additionalDirectories.some((folder) => !mexericaKept.includes(folder))) void this.codexAcpClient.mexericaApplyPermissions({ ...sessionState, additionalDirectories: mexericaKept }).catch((error) => logger.error('Could not take the project folder back', error));\n`,
    )
    patched = replaceOnce(
      patched,
      'async handleElicitation(params) {\n    try {',
      'async handleElicitation(params) {\n    try {\n      await nuphosAuthorizeComputerUse(params, this.cancellationSignal);',
    )
    if (patched.match(THREAD_HOMES)?.length !== 2)
      throw new Error('Desktop adapter patch anchor moved: Codex thread homes')
    patched = patched.replace(
      THREAD_HOMES,
      (line) =>
        `${line}  mexericaThreadBots.set(threadId, meta?.['ai.nuphos/codex']?.env?.NUPHOS_SESSION_ID)\n`,
    )
    // The same `nuphos-desktop` server as Claude's, at each of Codex's three session handoffs.
    const handoffs = patched.match(CODEX_HANDOFF)?.length ?? 0

    if (handoffs !== 3) throw new Error('Desktop adapter patch anchor moved: Codex MCP servers')
    // The injected server takes the session's HOME from the runtime patch's inlined helper.
    if (!patched.includes('function nuphosSessionHomeEnv('))
      throw new Error('Desktop adapter patch anchor moved: Codex nuphosSessionHomeEnv')
    patched = patched.replace(
      CODEX_HANDOFF,
      (_, fallback = '') =>
        `nuphosBoxDesktopMcpServers(nuphosBridgeMcpServers(request.mcpServers${fallback}), request._meta?.['ai.nuphos/codex']?.env, process.env)`,
    )
  }
  if (provider === 'codex') patched = withCodexNoAi(patched)
  const shebang = /^#![^\n]*\n/u.exec(patched)?.[0] ?? ''

  const claudeEnv =
    provider === 'claude-code'
      ? `import { constants as nuphosDesktopFs, mkdirSync as nuphosDesktopMkdir, writeFileSync as nuphosDesktopWrite } from 'node:fs';\nimport { join as nuphosDesktopJoin } from 'node:path';\n${nuphosDesktopClaudeEnv.toString()}\n${nuphosBoxDesktopMcpServers.toString()}\n${nuphosReloadSkillPlugins.toString()}\n`
      : ''

  const computerUse =
    provider === 'codex'
      ? `${nuphosAuthorizeComputerUse.toString()}\n${nuphosBoxDesktopMcpServers.toString()}\n`
      : ''

  const out = `${shebang}${computerUse}${claudeEnv}${SKILLS_SYNC}${provider === 'codex' ? THREAD_BOTS : ''}${LINKED_REPOS}\n${patched.slice(shebang.length)}`

  return provider === 'claude-code' || provider === 'codex' ? withTerminalKeyTurn(out) : out
}

// `read_bot_package` (MEP-1935): the Bot reads a skill or a command its own package brought, on any
// AI, since only some of them load skills by themselves. It reads text and grants nothing. The
// starting notes are for the owner to read, so they are not given here.
import { getConversationBySessionId } from '@/lib/agent/db'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { isBergaStep } from '../berga/step-key'
import { SCREEN_DEFINITIONS, SCREEN_PACKAGES, screenHandlers } from '../screen-render/tool'

import { CONFERIR_AGENDA, conferirAgenda } from './agenda'
import { CONFERIR_CONTA, conferirConta } from './conta'
import { CONTAR_POST, SOCIAL_PACKAGES } from './contar-post'
import { livePackageDeps, readPackage } from './context'
import { missingNote, missingProviders } from './model'
import { contarComOrigem } from './origem-fonte'
import { packageItem, READ_BOT_PACKAGE } from './own-read'
import { PREPARAR_LEITURA_SPARK, prepararLeituraSpark } from './spark'
import { CONFERIR_TRIAGEM, conferirTriagem } from './triagem'

import type { PackageDeps } from './context'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'

const READ = {
  name: READ_BOT_PACKAGE,
  description:
    'Read one of the skills or commands listed under "Your package" in your instructions. Pass its name; for a skill, pass file to read another of its files.',
  inputSchema: toolInputJsonSchema(packageItem),
}

const EMPTY: PreviewToolModule = { definitions: [], handlers: () => ({}) }

async function read(ctx: PreviewToolContext, args: Record<string, unknown>, deps: PackageDeps) {
  const parsed = packageItem.safeParse(args)

  if (!parsed.success) return toolError('package_name_required: pass a name from your package')
  const context = await readPackage(ctx.sessionId, ctx.teamId, deps)

  if (!context) return toolError('package_not_found: this Bot has no package')
  const { installed, source } = context
  const key = parsed.data.name.replace(/^\//u, '').toLowerCase()
  const command = installed.commands.find((item) => item.key === key)
  const skill = installed.skills.find((item) => item.key === key)
  // A name both have is the skill, unless it was asked for as a command.
  const asCommand = command && (parsed.data.name.startsWith('/') || !skill)

  if (deps === livePackageDeps && source.sessionId !== ctx.sessionId) {
    const task = await getConversationBySessionId(ctx.sessionId)
    const requestKey = task?.delegation?.requestId

    if (task?.parentSessionId === source.sessionId && requestKey && isBergaStep(requestKey)) {
      const { requiredMethodRead } = await import('../berga/dispatch-method')
      const blocked = await requiredMethodRead(
        {
          userId: ctx.userId,
          teamId: ctx.teamId,
          sessionId: ctx.sessionId,
          botId: source.sessionId,
          key: requestKey,
        },
        { revision: installed.revision, packageVersion: installed.version },
      )

      if (blocked) return toolError(blocked)
    }
  }
  const found = asCommand ? command : skill

  if (!found) return toolError('package_item_not_found: use a name listed under "Your package"')
  const missing = found.needs.length
    ? missingProviders(found.needs, await deps.ready(source, ctx.userId))
    : []

  if (missing.length) {
    const note = missingNote(`"${found.key}"`, missing)

    return toolError(`connection_missing: ${note}`)
  }
  if (asCommand) return toolResult({ command: command.key, prompt: command.prompt })
  const path = parsed.data.file ?? 'SKILL.md'
  const file = skill?.files.find((item) => item.path === path)

  if (!skill || !file) return toolError('package_file_not_found: this skill has no such file')

  return toolResult({
    skill: skill.key,
    file: path,
    text: file.text,
    files: skill.files.map((item) => item.path),
  })
}

// Like Conta, these helpers only calculate on values passed by the Agent. Never grant a connector.
function calculator(packageId: string) {
  switch (packageId) {
    case 'agenda':
      return { definition: CONFERIR_AGENDA, run: conferirAgenda }
    case 'triagem-email':
      return { definition: CONFERIR_TRIAGEM, run: conferirTriagem }
    case 'contabilidade-brasil':
      return { definition: CONFERIR_CONTA, run: conferirConta }
  }
}

/** The tool only where there is a package to read; no tool bytes otherwise. */
export async function botPackageToolModule(
  ctx: PreviewToolContext,
  deps: PackageDeps = livePackageDeps,
): Promise<PreviewToolModule> {
  const installed = (await readPackage(ctx.sessionId, ctx.teamId, deps))?.installed

  if (!installed || ![installed.skills, installed.commands].some((l) => l.length)) return EMPTY
  const conta = installed.packageId === 'contabilidade-brasil'
  const social = SOCIAL_PACKAGES.has(installed.packageId)
  const screens = SCREEN_PACKAGES.has(installed.packageId)
  const helper = calculator(installed.packageId)
  const spark = installed.packageId === 'agenda' || installed.packageId === 'triagem-email'

  return {
    definitions: [
      READ,
      ...(conta ? [CONFERIR_CONTA] : []),
      ...(social ? [CONTAR_POST] : []),
      ...(screens ? SCREEN_DEFINITIONS : []),
      ...(helper ? [helper.definition] : []),
      ...(spark ? [PREPARAR_LEITURA_SPARK] : []),
    ],
    handlers: (current) => {
      const handlers: Record<string, ToolHandler> = {
        read_bot_package: (args) => read(current, args, deps),
      }

      if (conta) handlers.conferir_conta = (args) => Promise.resolve(conferirConta(args))
      if (social) handlers.contar_post = (args) => contarComOrigem(args, current)
      if (screens) Object.assign(handlers, screenHandlers(current))
      if (helper) handlers[helper.definition.name] = (args) => Promise.resolve(helper.run(args))

      if (spark)
        handlers.preparar_leitura_spark = (args) =>
          Promise.resolve(prepararLeituraSpark(installed.packageId, args))

      return handlers
    },
  }
}

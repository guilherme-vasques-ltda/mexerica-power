import { config } from '@/config'
import { getSystemPrompt, loadTemplate, renderPromptTemplate } from '@/lib/agent/system-prompt'
import { logEvent } from '@/lib/observability'

import type { ResolvedPrompt } from '@/lib/agent/system-prompt'

// Every Bot reads the Mexerica core first, then the origin's base prompt from its own file, so
// upstream fixes keep arriving. Replace product identity, reporting and memory guidance by
// heading. A missing anchor falls back to the origin's prompt and fails the contract tests.
const UPSTREAM_FILE = 'atlas-agent-system.md'
const CORE_FILE = 'core.md'
const CORE_DIR = new URL('./', import.meta.url)
const ENGINE_FILE = 'core-engine.md'
const REPORTING_FILE = 'reporting.md'

/** When and how Bots and Berga keep things in Notes and People on their own (MEPO-487). */
export const PERSONAL_SAVE_FILE = 'personal-save.md'

export const UPSTREAM_OPENING = 'You are the Nuphos Agent.'
export const UPSTREAM_ZEABUR_HEADING = '# Nuphos ≠ Zeabur'
/** The origin's section on reporting problems: its body points at the origin's public route. */
export const UPSTREAM_REPORTING_HEADING = '# Reporting Nuphos problems'

/** The origin's reporting section with the body of Mexerica's own, which sends through a card. */
export function withMexericaReporting(upstream: string, reporting: string): string {
  return replaceBody(upstream, UPSTREAM_REPORTING_HEADING, reporting)
}

function replaceBody(upstream: string, heading: string, body: string): string {
  const start = upstream.indexOf(`\n${heading}\n`)
  const end = start < 0 ? -1 : upstream.indexOf('\n# ', start + 1)

  if (end < 0) throw new Error(`Upstream prompt anchors missing: ${heading}`)
  const head = start + heading.length + 2

  return `${upstream.slice(0, head)}\n${body.trim()}\n${upstream.slice(end)}`
}

/** The origin's base prompt behind the Mexerica core, without what describes another product. */
export function withMexericaCore(upstream: string, core: string): string {
  const openingEnd = upstream.indexOf('\n\n')
  const zeabur = upstream.indexOf(`\n${UPSTREAM_ZEABUR_HEADING}\n`)
  const afterZeabur = zeabur < 0 ? -1 : upstream.indexOf('\n# ', zeabur + 1)
  const missing = [
    !upstream.startsWith(UPSTREAM_OPENING) || openingEnd < 0 ? UPSTREAM_OPENING : null,
    zeabur < 0 || afterZeabur < 0 ? UPSTREAM_ZEABUR_HEADING : null,
  ].filter(Boolean)

  if (missing.length) throw new Error(`Upstream prompt anchors missing: ${missing.join(', ')}`)

  const rest = upstream.slice(openingEnd + 2, zeabur + 1) + upstream.slice(afterZeabur + 1)

  return `${core.trim()}\n\n${rest}`
}

/**
 * The Mexerica core for the Engine, which reads none of the origin's base prompt. It has four chat
 * actions, so it reads a core of its own; once it has the other runtimes' tools, it reads CORE_FILE.
 */
export function agentCorePrompt(): string {
  return corePromptFile(ENGINE_FILE)
}

/** A core file of this folder, trimmed; empty with the core prompt off or the file unreadable. */
export function corePromptFile(file: string): string {
  if (!config.mexericaAgentCorePrompt) return ''
  try {
    return loadTemplate(file, CORE_DIR).trim()
  } catch (error) {
    logEvent('error', 'mexerica.agent_prompt.core_missing', { file, error: String(error) })

    return ''
  }
}

/** The rules for saving to Notes and People, for a prompt that does not read CORE_FILE. */
export function personalSaveGuide(): string {
  return corePromptFile(PERSONAL_SAVE_FILE)
}

/** The base prompt every conversation's system prompt starts with. */
export async function agentBasePrompt(locale: string, dir?: URL): Promise<ResolvedPrompt> {
  if (!config.mexericaAgentCorePrompt) return getSystemPrompt(locale)
  let template: string

  try {
    template = withMexericaReporting(
      withMexericaCore(
        replaceBody(
          loadTemplate(UPSTREAM_FILE, dir).replace(
            'Before you answer, search:',
            'For external research, search allowed sources first:',
          ),
          '# Memory',
          loadTemplate('memory.md', CORE_DIR),
        ),
        `${loadTemplate(CORE_FILE, CORE_DIR).trim()}\n\n${loadTemplate(PERSONAL_SAVE_FILE, CORE_DIR)}`,
      ),
      loadTemplate(REPORTING_FILE, CORE_DIR),
    )
  } catch (error) {
    logEvent('error', 'mexerica.agent_prompt.anchor_missing', { error: String(error) })

    return getSystemPrompt(locale)
  }

  return {
    prompt: renderPromptTemplate(UPSTREAM_FILE, template, { locale }),
    slug: UPSTREAM_FILE,
  }
}

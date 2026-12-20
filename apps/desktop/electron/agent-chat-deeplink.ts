// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { publicProtocol } from '../../backend/src/mexerica/app-link.ts'
import { stripInvisibleChars } from '../../backend/src/mexerica/invisible-chars.ts'
import {
  MAX_PROMPT_LINK_PROMPT_CHARS,
  MAX_PROMPT_LINK_TITLE_CHARS,
} from '../src/mexerica/prompt-link/buildPromptLink.ts'
import { isRepoName } from '../src/mexerica/projects/contract.ts'

import path from 'node:path'

import { isValidPathId } from './atlas/request-path.ts'

export type AgentChatDeepLinkPayload = {
  prompt: string
  files: string[]
  cwd?: string
  source?: string
  teamId?: string
  projectId?: string
  groupId?: string
  repo?: string
  pr?: number
  title?: string
  strippedInvisible?: boolean
}

const HOST = 'agent-chat'
const PR = /^[1-9]\d{0,9}$/

function normalizeFilePath(filePath: string, cwd?: string): string {
  if (!cwd || path.isAbsolute(filePath) || !path.isAbsolute(cwd)) return filePath

  return path.resolve(cwd, filePath)
}

function readId(value: string | null): string | undefined {
  const id = value?.trim() ?? ''

  return isValidPathId(id) ? id : undefined
}

function readRepo(value: string | null): string | undefined {
  const repo = value?.trim() ?? ''

  return isRepoName(repo) ? repo : undefined
}

function readPr(value: string | null): number | undefined {
  const raw = value?.trim() ?? ''

  if (!PR.test(raw)) return undefined
  const pr = Number(raw)

  return Number.isSafeInteger(pr) && pr > 0 ? pr : undefined
}

function readTitle(value: string | null): string | undefined {
  const title = value ? stripInvisibleChars(value).trim() : ''

  if (!title || title.length > MAX_PROMPT_LINK_TITLE_CHARS) return undefined

  return title
}

export function isAgentChatUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl)

    return url.protocol === publicProtocol && url.hostname === HOST
  } catch {
    return false
  }
}

/**
 * Reads a `mexerica://agent-chat` link. Any app or page can open one, so what it
 * carries only fills a new chat's composer; the user sends it.
 */
export function parseAgentChatUrl(rawUrl: string): AgentChatDeepLinkPayload | null {
  let url: URL

  try {
    url = new URL(rawUrl)
  } catch {
    return null
  }
  if (url.protocol !== publicProtocol || url.hostname !== HOST) return null

  const rawPrompt = url.searchParams.get('prompt') ?? ''
  const rawTitle = url.searchParams.get('title')

  if (rawPrompt.length > MAX_PROMPT_LINK_PROMPT_CHARS) return null
  const cleanedPrompt = stripInvisibleChars(rawPrompt)
  const prompt = cleanedPrompt.trim()
  const cleanedTitle = rawTitle ? stripInvisibleChars(rawTitle) : rawTitle
  const title = readTitle(cleanedTitle)
  const strippedInvisible =
    cleanedPrompt !== rawPrompt || (rawTitle !== null && cleanedTitle !== rawTitle)
  const cwd = url.searchParams.get('cwd')?.trim() || undefined
  const files = Array.from(
    new Set(
      [...url.searchParams.getAll('file'), ...url.searchParams.getAll('files')]
        .map((file) => file.trim())
        .filter(Boolean)
        .map((file) => normalizeFilePath(file, cwd)),
    ),
  )
  const source = url.searchParams.get('source')?.trim() || undefined
  const teamId =
    (url.searchParams.get('teamId') ?? url.searchParams.get('team_id'))?.trim() || undefined
  const projectId = readId(url.searchParams.get('projectId'))
  const groupId = readId(url.searchParams.get('groupId'))
  const repo = readRepo(url.searchParams.get('repo'))
  const pr = readPr(url.searchParams.get('pr'))

  if (!prompt && files.length === 0) return null
  const payload: AgentChatDeepLinkPayload = { prompt, files, cwd, source, teamId }

  if (projectId) payload.projectId = projectId
  if (groupId) payload.groupId = groupId
  if (repo) payload.repo = repo
  if (pr) payload.pr = pr
  if (title) payload.title = title
  if (strippedInvisible) payload.strippedInvisible = true

  return payload
}

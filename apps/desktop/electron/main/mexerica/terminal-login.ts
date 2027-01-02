import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, readlinkSync, symlinkSync, unlinkSync } from 'node:fs'
import path from 'node:path'

import { minimaxSignedIn } from '../../../../runtime/image/minimax-auth.mjs'
import { agentHomeName, LOGIN_FILE } from '../local-runtime/providers.ts'

import { hermesModel, writeHermesConfig } from './terminal-hermes.ts'

import type { LocalRuntimeState } from '../local-runtime/controller-types.ts'
import type { LocalAgentProvider } from '../local-runtime/providers.ts'

const linked: LocalAgentProvider[] = ['grok', 'dsh', 'hermes', 'cursor', 'codebuddy', 'minimax']

type Session = { userId: string | null; signal: AbortSignal }
type Offer = { id: string; signal: AbortSignal; fingerprint: string }
type Link = { from: string; to: string }

// Neither a redirected directory nor an existing credential is a destination for a new link.
function plainParents(root: string, file: string) {
  let dir = root

  for (const part of path.dirname(file).split(path.sep)) {
    dir = path.join(dir, part)
    const entry = lstatSync(dir, { throwIfNoEntry: false })

    if (entry && !entry.isDirectory()) return false
  }

  return true
}

function candidate(
  provider: LocalAgentProvider,
  owner: string,
  data: string,
  state: LocalRuntimeState,
  session: Session,
) {
  const agent = state.agents[provider]
  const file = LOGIN_FILE[provider]

  if (
    !file ||
    !session.userId ||
    path.basename(session.userId) !== session.userId ||
    ['.', '..'].includes(session.userId) ||
    session.signal.aborted ||
    state.userId !== session.userId ||
    state.connection === 'revoked' ||
    !agent?.available ||
    agent.adopted ||
    !agent.cli?.installed ||
    agent.cli.loggedIn !== false
  )
    return
  const relative = path.join('users', session.userId, agentHomeName(provider))
  const files = provider === 'minimax' ? [file, path.join(path.dirname(file), 'auth.json')] : [file]
  const links: Link[] = []
  const stamps: string[] = [state.userId, provider, agent.cli.path]
  let model: ReturnType<typeof hermesModel>

  for (const name of files) {
    const dest = path.join(relative, name)

    if (!plainParents(owner, name) || !plainParents(data, dest)) return
    const from = path.join(owner, name)
    const to = path.join(data, dest)
    const stat = lstatSync(from, { throwIfNoEntry: false, bigint: true })

    if (
      !stat?.isFile() ||
      stat.size <= 2n ||
      stat.size > 262144n ||
      lstatSync(to, { throwIfNoEntry: false })
    )
      return
    const content = readFileSync(from)

    if (provider === 'minimax' && name === file && !minimaxSignedIn(content.toString('utf8')))
      return
    if (
      provider === 'dsh' &&
      !/^[ \t]*DEEPSEEK_API_KEY:[ \t]*[^\s#]/mu.test(content.toString('utf8'))
    )
      return
    if (provider === 'hermes') {
      model = hermesModel(owner, path.join(data, relative), content.toString('utf8'))
      if (!model) return
      stamps.push(createHash('sha256').update(JSON.stringify(model)).digest('hex'))
    }
    stamps.push(createHash('sha256').update(content).digest('hex'))
    links.push({ from, to })
    stamps.push(from, to, String(stat.dev), String(stat.ino), String(stat.ctimeNs))
  }

  return { links, model, home: path.join(data, relative), fingerprint: JSON.stringify(stamps) }
}

// Desktop IPC only. The renderer sees a short-lived offer id, never a file or credential.
export function terminalLogins() {
  const offers = new Map<LocalAgentProvider, Offer>()
  const pending = new Set<LocalAgentProvider>()

  function offer(
    provider: LocalAgentProvider,
    owner: string,
    data: string,
    state: LocalRuntimeState,
    session: Session,
  ) {
    const previous = offers.get(provider)

    offers.delete(provider)
    if (pending.has(provider)) return
    try {
      const item = candidate(provider, owner, data, state, session)

      if (!item) return
      const id =
        previous && previous.signal === session.signal && previous.fingerprint === item.fingerprint
          ? previous.id
          : randomUUID()

      offers.set(provider, { id, signal: session.signal, fingerprint: item.fingerprint })

      return { ...item, id }
    } catch {
      return
    }
  }

  return {
    preview(owner: string, data: string, state: LocalRuntimeState, session: Session) {
      for (const provider of linked) {
        const item = offer(provider, owner, data, state, session)

        if (item) state.agents[provider].terminalOffer = item.id
        else if (state.agents[provider]) delete state.agents[provider].terminalOffer
      }
    },
    async confirm(
      key: unknown,
      id: unknown,
      owner: string,
      data: string,
      state: LocalRuntimeState,
      session: Session,
      adopt: () => Promise<unknown>,
    ) {
      const provider = linked.find((p) => p === key)
      const item = provider && offer(provider, owner, data, state, session)

      if (!provider || !item || item.id !== id) throw new Error('Sign-in unavailable')
      pending.add(provider)
      offers.delete(provider)
      const created: Link[] = []

      try {
        for (const link of item.links) {
          mkdirSync(path.dirname(link.to), { recursive: true, mode: 0o700 })
          symlinkSync(link.from, link.to, 'file')
          created.push(link)
        }
        if (item.model?.next !== undefined) writeHermesConfig(item.home, item.model.next)
        await adopt()
        if (session.signal.aborted) throw new Error('Sign-in unavailable')
      } catch {
        for (const link of created) {
          try {
            if (readlinkSync(link.to) === link.from) unlinkSync(link.to)
          } catch {
            /* Already removed or replaced. */
          }
        }
        try {
          if (item.model?.next !== undefined) writeHermesConfig(item.home, item.model.previous)
        } catch {
          /* With no login beside it, the model alone signs nothing in. */
        }
        throw new Error('Sign-in unavailable')
      } finally {
        pending.delete(provider)
      }
    },
  }
}

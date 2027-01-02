// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  cosine,
  fuse,
  semanticQuery,
  validVector,
} from '../../../backend/src/mexerica/memory-hybrid/rank.ts'

import { sensitive } from './sources.ts'

import type { Encoder } from '../../../backend/src/mexerica/memory-hybrid/encoder.ts'
import type { MemoryProject } from '../../src/mexerica/project-memory/contract.ts'
import type { Evidence } from './recall.ts'
import type { ProjectSource } from './sources.ts'

const TIMEOUT = 500
const DOCUMENTS = 15
const MINIMUM = 0.55

export type ProjectEncoder = () => Encoder | undefined
type Scores = Map<ProjectSource, number>
export type LocalRanking = { decisions: ProjectSource[]; scores: Scores }
export type Hit = { source: ProjectSource; score: number; from: string; excerpt: string }

// Take turns between repositories and recent decisions, even if a large
// repository sorts first. The first 510 characters are also the fallback citation.
function samples(evidence: Evidence[], decisions: ProjectSource[]) {
  const pools = evidence.map(({ files }) =>
    files.filter((f) => /^(?:readme\.md|docs\/.+\.md)$/i.test(f.path)),
  )

  pools.push(decisions)
  const result: ProjectSource[] = []

  for (let i = 0; pools.some((pool) => i < pool.length); i++) {
    for (const pool of pools) {
      const file = pool[i]

      if (!file || sensitive(file.text)) continue
      result.push(file)
      if (result.length === DOCUMENTS) return result
    }
  }

  return result
}

function input(text: string, project: MemoryProject) {
  // The local worker receives prose only, never source labels or account metadata.
  const anonymous = project.folders.reduce((value, folder) => value.replaceAll(folder, ' '), text)
  const prose = anonymous.replace(/(?:https?:\/\/|file:\/\/|[a-z]:[\\/]|[~/\\])\S*/giu, ' ')

  return prose.replaceAll(project.name, ' ').replace(/\s+/gu, ' ').trim()
}

async function scores(
  project: MemoryProject,
  query: string,
  evidence: Evidence[],
  decisions: ProjectSource[],
  getEncoder?: ProjectEncoder,
): Promise<Scores> {
  const result: Scores = new Map()
  let timer: ReturnType<typeof setTimeout> | undefined

  try {
    if (!getEncoder || !semanticQuery(query) || sensitive(query)) return result
    const question = input(query, project)

    if (!question) return result
    const snippets = samples(evidence, decisions)
      .map((source) => ({
        source,
        text: input(source.text.slice(0, 510), project),
      }))
      .filter(({ text }) => text)

    if (!snippets.length) return result
    const encoder = getEncoder()

    if (!encoder) return result
    const texts = [question, ...snippets.map(({ text }) => text)]
    const vectors = await Promise.race([
      encoder.encode(texts, TIMEOUT),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), TIMEOUT)
      }),
    ])

    if (vectors?.length !== texts.length || !vectors.every(validVector)) return result
    for (const [i, { source }] of snippets.entries()) {
      result.set(source, cosine(vectors[0], vectors[i + 1]))
    }
  } catch {
    // Cold start, timeout or malformed response leaves literal matching unchanged.
    result.clear()
  } finally {
    clearTimeout(timer)
  }

  return result
}

// The keys are live objects from this one authorized snapshot. No queries,
// snippets or vectors are retained in the catalog or shared across turns.
export async function rankLocal(
  project: MemoryProject,
  query: string,
  evidence: Evidence[],
  getEncoder?: ProjectEncoder,
): Promise<LocalRanking> {
  const decisions = (project.decisions ?? []).map((entry, i) => ({
    path: `Decision-${String(i + 1)}`,
    text: entry.text,
    hash: String(entry.observedAt),
  }))

  return { decisions, scores: await scores(project, query, evidence, decisions, getEncoder) }
}

export function semanticMatch(scores: Scores, source: ProjectSource) {
  return (scores.get(source) ?? 0) >= MINIMUM
}

// Rerank only the sampled documents and decisions. Preserve the positions of
// instructions and externally authorized references, including the live Wiki.
export function combine(hits: Hit[], scores: Scores): Hit[] {
  if (!scores.size) return hits
  const indices = hits.map((_, i) => i).filter((i) => scores.has(hits[i].source))
  const value = (i: number) => scores.get(hits[i].source) ?? 0
  const semantic = indices.filter((i) => value(i) >= MINIMUM).sort((a, b) => value(b) - value(a))

  if (!semantic.length) return hits
  const lexical = indices.filter((i) => hits[i].score > 0)
  const order = fuse(lexical.map(String), semantic.map(String), indices.length)
  const result = [...hits]

  for (const [i, id] of order.entries()) result[indices[i]] = hits[Number(id)]

  return result
}

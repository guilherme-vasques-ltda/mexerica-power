import { z } from 'zod'

import {
  MAX_EVIDENCE_CLAIMS,
  MAX_EVIDENCE_DATE_LENGTH,
  MAX_EVIDENCE_GAP_TEXT_LENGTH,
  MAX_EVIDENCE_GAPS,
  MAX_EVIDENCE_ID_LENGTH,
  MAX_EVIDENCE_NOTE_LENGTH,
  MAX_EVIDENCE_REF_ID_LENGTH,
  MAX_EVIDENCE_REFS_PER_CLAIM,
  MAX_EVIDENCE_SOURCES,
  MAX_EVIDENCE_TEXT_LENGTH,
  MAX_TITLE_LENGTH,
} from '../limits.mjs'

export const EVIDENCE_MODES = ['check', 'compare']
export const EVIDENCE_CONFLICT_POLICIES = ['contested', 'abstain']
export const EVIDENCE_SOURCE_KINDS = ['wiki', 'notebook', 'project', 'document', 'web', 'quoted']
export const EVIDENCE_INTERNAL_SOURCE_KINDS = Object.freeze([
  'wiki',
  'notebook',
  'project',
  'document',
  'quoted',
])
const INTERNAL_SOURCE_KIND_SET = new Set(EVIDENCE_INTERNAL_SOURCE_KINDS)
export const EVIDENCE_RELATIONS = ['supports', 'contradicts', 'qualifies']
export const EVIDENCE_DECISIONS = ['supported', 'refuted', 'contested', 'conditional', 'unknown']
export const EVIDENCE_GAP_REASONS = [
  'no-evidence',
  'need-two-sources',
  'expired',
  'low-authority',
  'conflict',
  'unverified-source',
]

export const EVIDENCE_CHECK_LIMITS = Object.freeze({
  maxTitleLength: MAX_TITLE_LENGTH,
  maxSources: MAX_EVIDENCE_SOURCES,
  minClaims: 1,
  maxClaims: MAX_EVIDENCE_CLAIMS,
  maxRefsPerClaim: MAX_EVIDENCE_REFS_PER_CLAIM,
  maxGaps: MAX_EVIDENCE_GAPS,
  maxTextLength: MAX_EVIDENCE_TEXT_LENGTH,
  maxNoteLength: MAX_EVIDENCE_NOTE_LENGTH,
})

const ISO_DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/u
const ISO_DATE_TIME_TZ_RE =
  /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/u

export function isValidIsoDateOrDateTime(value) {
  if (typeof value !== 'string') return false
  const match = ISO_DATE_ONLY_RE.exec(value) ?? ISO_DATE_TIME_TZ_RE.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const calendar = new Date(Date.UTC(year, month - 1, day))
  if (
    calendar.getUTCFullYear() !== year ||
    calendar.getUTCMonth() + 1 !== month ||
    calendar.getUTCDate() !== day
  ) {
    return false
  }
  return Number.isFinite(Date.parse(value))
}

export const evidenceSourceSchema = z
  .object({
    id: z.number().int().positive(),
    refId: z.string().trim().min(1).max(MAX_EVIDENCE_REF_ID_LENGTH).optional(),
    title: z.string().trim().min(1).max(MAX_TITLE_LENGTH),
    kind: z.enum(EVIDENCE_SOURCE_KINDS),
    quoted: z.boolean().optional(),
    expiresAt: z.string().trim().min(1).max(MAX_EVIDENCE_DATE_LENGTH).optional(),
    excerpt: z.string().trim().min(1).max(MAX_EVIDENCE_TEXT_LENGTH).optional(),
  })
  .strict()

export const evidenceRefSchema = z
  .object({
    sourceId: z.number().int().positive(),
    relation: z.enum(EVIDENCE_RELATIONS),
  })
  .strict()

export const evidenceClaimSchema = z
  .object({
    id: z.string().trim().min(1).max(MAX_EVIDENCE_ID_LENGTH),
    text: z.string().trim().min(1).max(MAX_EVIDENCE_TEXT_LENGTH),
    required: z.boolean().optional(),
    decision: z.enum(EVIDENCE_DECISIONS).optional(),
    note: z.string().trim().min(1).max(MAX_EVIDENCE_NOTE_LENGTH).optional(),
    evidence: z.array(evidenceRefSchema).max(MAX_EVIDENCE_REFS_PER_CLAIM),
  })
  .strict()

export const evidenceGapSchema = z
  .object({
    text: z.string().trim().min(1).max(MAX_EVIDENCE_GAP_TEXT_LENGTH),
    reason: z.enum(EVIDENCE_GAP_REASONS),
  })
  .strict()

export const evidenceCheckPropsSchema = z
  .object({
    title: z.string().trim().min(1).max(MAX_TITLE_LENGTH).optional(),
    mode: z.enum(EVIDENCE_MODES).default('check'),
    asOf: z.string().trim().min(1).max(MAX_EVIDENCE_DATE_LENGTH).optional(),
    onConflict: z.enum(EVIDENCE_CONFLICT_POLICIES).default('contested'),
    sources: z.array(evidenceSourceSchema).max(MAX_EVIDENCE_SOURCES),
    claims: z.array(evidenceClaimSchema).min(1).max(MAX_EVIDENCE_CLAIMS),
    overall: z.enum(EVIDENCE_DECISIONS).optional(),
    gaps: z.array(evidenceGapSchema).max(MAX_EVIDENCE_GAPS).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.asOf !== undefined && !isValidIsoDateOrDateTime(value.asOf)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['asOf'],
        message: 'asOf must be a valid ISO date or date-time',
      })
    }

    const sourceIds = new Set()
    for (let i = 0; i < value.sources.length; i += 1) {
      const source = value.sources[i]
      if (sourceIds.has(source.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['sources', i, 'id'],
          message: `Duplicate source id: ${source.id}`,
        })
      }
      sourceIds.add(source.id)
      if (source.expiresAt !== undefined && !isValidIsoDateOrDateTime(source.expiresAt)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['sources', i, 'expiresAt'],
          message: 'expiresAt must be a valid ISO date or date-time',
        })
      }
    }

    const claimIds = new Set()
    for (let i = 0; i < value.claims.length; i += 1) {
      const claim = value.claims[i]
      if (claimIds.has(claim.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['claims', i, 'id'],
          message: `Duplicate claim id: ${claim.id}`,
        })
      }
      claimIds.add(claim.id)
      for (let j = 0; j < claim.evidence.length; j += 1) {
        const ref = claim.evidence[j]
        if (!sourceIds.has(ref.sourceId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['claims', i, 'evidence', j, 'sourceId'],
            message: `Unknown evidence sourceId: ${ref.sourceId}`,
          })
        }
      }
    }
  })

export function isEvidenceSourceExpired(source, asOf) {
  if (!source?.expiresAt || !asOf) return false
  if (!isValidIsoDateOrDateTime(source.expiresAt) || !isValidIsoDateOrDateTime(asOf)) return true
  return Date.parse(source.expiresAt) <= Date.parse(asOf)
}

function effectiveAsOf(propsAsOf, optionAsOf) {
  const validProps =
    propsAsOf !== undefined && isValidIsoDateOrDateTime(propsAsOf) ? propsAsOf : undefined
  const validOption =
    optionAsOf !== undefined && isValidIsoDateOrDateTime(optionAsOf) ? optionAsOf : undefined
  if (validProps && validOption) {
    return Date.parse(validProps) > Date.parse(validOption) ? validProps : validOption
  }
  return validOption ?? validProps ?? new Date().toISOString()
}

function sourceIdentity(source) {
  if (source.refId && source.refId.trim().length > 0) {
    return `ref:${source.refId.trim().toLowerCase()}`
  }
  return `title:${source.title.trim().replace(/\s+/gu, ' ').toLowerCase()}`
}

function isLowAuthoritySource(source) {
  return source?.quoted === true || source?.kind === 'quoted'
}

function isUnverifiedExternalSource(source) {
  return source?.kind === 'web'
}

function clampGapText(text) {
  return text.length > MAX_EVIDENCE_GAP_TEXT_LENGTH
    ? `${text.slice(0, MAX_EVIDENCE_GAP_TEXT_LENGTH - 1)}…`
    : text
}

/**
 * Recomputes every claim decision, overall decision, and gap list deterministically from the
 * evidence relations, expiry dates, source authority, conflict policy, and compare mode.
 * Never trusts a model-supplied decision, overall verdict, or gaps list.
 *
 * Conflict policy rules:
 * - A single source emitting both `supports` and `contradicts` for the same claim is aggregated
 *   as `qualifies` (with a `conflict` gap), rather than claiming two distinct sources disagree.
 * - Distinct valid sources emitting `supports` and `contradicts` yield claim decision `contested`.
 * - A `contradicts` ref from an expired or quoted source still emits a `conflict` gap so it is
 *   never silently dropped.
 * - `refuted` always takes precedence over `contested` for `overall`.
 * - Under `onConflict: 'abstain'`, each contested claim stays `contested` so the user sees which
 *   claim has disagreeing sources, while `overall` becomes `unknown`.
 * - Unverified `web` sources can qualify or refute a claim, never back `supported` on their own.
 * - `required: false` with no valid evidence stays `unknown` (never softens to `conditional`).
 * - In `compare` mode, each claim needs at least 2 distinct valid sources (by `refId`, else title).
 */
export function evaluateEvidenceCheck(props, options = {}) {
  const mode = props.mode ?? 'check'
  const onConflict = props.onConflict ?? 'contested'
  const asOf = effectiveAsOf(props.asOf, options.asOf)
  const sourceById = new Map(props.sources.map((source) => [source.id, source]))
  const gaps = []
  const seenGapKeys = new Set()
  const addGap = (text, reason) => {
    const trimmed = clampGapText(String(text).trim())
    if (!trimmed || gaps.length >= MAX_EVIDENCE_GAPS) return
    const key = `${reason}:${trimmed}`
    if (seenGapKeys.has(key)) return
    seenGapKeys.add(key)
    gaps.push({ text: trimmed, reason })
  }

  const evaluatedClaims = props.claims.map((claim) => {
    let supports = 0
    let contradicts = 0
    let qualifies = 0
    let sawExpired = false
    let sawLowAuthority = false
    let sawUnverifiedWeb = false
    const byIdentity = new Map()

    for (const ref of claim.evidence) {
      const source = sourceById.get(ref.sourceId)
      if (!source) continue
      if (isEvidenceSourceExpired(source, asOf)) {
        sawExpired = true
        addGap(source.title, 'expired')
        if (ref.relation === 'contradicts') addGap(claim.text, 'conflict')
        continue
      }
      if (isLowAuthoritySource(source)) {
        sawLowAuthority = true
        addGap(source.title, 'low-authority')
        if (ref.relation === 'contradicts') addGap(claim.text, 'conflict')
        continue
      }

      const key = sourceIdentity(source)
      let entry = byIdentity.get(key)
      if (!entry) {
        entry = { relations: new Set(), unverifiedWeb: isUnverifiedExternalSource(source) }
        byIdentity.set(key, entry)
      }
      entry.relations.add(ref.relation)
      if (isUnverifiedExternalSource(source)) {
        entry.unverifiedWeb = true
        sawUnverifiedWeb = true
        addGap(source.title, 'unverified-source')
      }
    }

    for (const entry of byIdentity.values()) {
      const hasSupport = entry.relations.has('supports')
      const hasContradict = entry.relations.has('contradicts')
      const hasQualify = entry.relations.has('qualifies')
      if (hasSupport && hasContradict) {
        qualifies += 1
        addGap(claim.text, 'conflict')
      } else if (hasContradict) {
        contradicts += 1
      } else if (hasSupport && entry.unverifiedWeb) {
        // External web sources without ledger verification cannot yield `supported` alone.
        qualifies += 1
      } else if (hasSupport && hasQualify) {
        qualifies += 1
      } else if (hasSupport) {
        supports += 1
      } else if (hasQualify) {
        qualifies += 1
      }
    }

    const distinctValidSources = byIdentity.size
    const requiresEvidence = claim.required !== false
    let decision
    if (contradicts > 0 && supports > 0) {
      decision = 'contested'
      addGap(claim.text, 'conflict')
    } else if (contradicts > 0) {
      decision = 'refuted'
    } else if (supports > 0 && qualifies > 0) {
      decision = 'conditional'
    } else if (supports > 0) {
      decision = 'supported'
    } else if (qualifies > 0) {
      decision = 'conditional'
    } else {
      decision = 'unknown'
      if (requiresEvidence && !sawExpired && !sawLowAuthority && !sawUnverifiedWeb) {
        addGap(claim.text, 'no-evidence')
      }
    }

    if (mode === 'compare' && distinctValidSources < 2) {
      addGap(claim.text, 'need-two-sources')
      if (distinctValidSources === 0 && decision !== 'refuted') {
        decision = 'unknown'
      } else if (decision === 'supported') {
        decision = 'conditional'
      }
    }

    return {
      ...claim,
      decision,
    }
  })

  let overall
  if (evaluatedClaims.some((claim) => claim.decision === 'refuted')) {
    overall = 'refuted'
  } else if (evaluatedClaims.some((claim) => claim.decision === 'contested')) {
    overall = onConflict === 'abstain' ? 'unknown' : 'contested'
  } else if (evaluatedClaims.some((claim) => claim.decision === 'unknown')) {
    overall = 'unknown'
  } else if (evaluatedClaims.some((claim) => claim.decision === 'conditional')) {
    overall = 'conditional'
  } else {
    overall = 'supported'
  }

  const { gaps: _ignoredGaps, ...propsWithoutGaps } = props
  return {
    ...propsWithoutGaps,
    mode,
    asOf,
    onConflict,
    claims: evaluatedClaims,
    overall,
    ...(gaps.length > 0 ? { gaps } : {}),
  }
}

/**
 * Checks an evidence-check block against a closed map/set of sources read during the current turn.
 * Internal sources (wiki, notebook, project, document, quoted) must carry a `refId` present in
 * the ledger. Authoritative metadata (`quoted`, `expiresAt`, `title`, `kind`, `excerpt`) is
 * copied from the ledger when available; an internal source never keeps a model-written excerpt. `asOf` is anchored to at least `options.asOf` / now so
 * expired sources cannot be hidden by omitting `asOf` or passing a past date.
 */
export function bindEvidenceCheckToTurnSources(props, turnSources, options = {}) {
  const map =
    turnSources instanceof Map
      ? turnSources
      : new Map(
          Array.isArray(turnSources) ? turnSources.map((item) => [item.refId.trim(), item]) : [],
        )
  const missing = []
  const boundSources = []

  for (const source of props.sources) {
    const trimmedRef = source.refId?.trim()
    if (!INTERNAL_SOURCE_KIND_SET.has(source.kind)) {
      if (trimmedRef && map.has(trimmedRef)) {
        const real = map.get(trimmedRef)
        boundSources.push({
          ...source,
          refId: trimmedRef,
          ...(real.quoted ? { quoted: true } : {}),
          ...(real.expiresAt ? { expiresAt: real.expiresAt } : {}),
        })
      } else {
        boundSources.push(source)
      }
      continue
    }

    if (!trimmedRef || !map.has(trimmedRef)) {
      missing.push(trimmedRef ? `${source.title} (${trimmedRef})` : source.title)
      continue
    }
    const real = map.get(trimmedRef)
    const { excerpt: _modelExcerpt, ...cited } = source
    boundSources.push({
      ...cited,
      refId: trimmedRef,
      title: real.title || source.title,
      ...(real.kind ? { kind: real.kind } : {}),
      ...(real.quoted ? { quoted: true } : {}),
      ...(real.expiresAt ? { expiresAt: real.expiresAt } : {}),
      ...(real.excerpt ? { excerpt: real.excerpt } : {}),
    })
  }

  if (missing.length > 0) {
    return {
      ok: false,
      code: 'EVIDENCE_SOURCE_UNBOUND',
      missing,
      reason: `Evidence check cites source(s) not read in this turn: ${missing.join(', ')}. Read them first or remove them.`,
    }
  }

  const nowIso = options.asOf ?? new Date().toISOString()
  const evaluated = evaluateEvidenceCheck({ ...props, sources: boundSources }, { asOf: nowIso })
  const { gaps, ...rest } = evaluated
  return {
    ok: true,
    props: gaps && gaps.length > 0 ? { ...rest, gaps } : rest,
  }
}

const DECISION_LABELS = {
  supported: 'Confirmado',
  refuted: 'Refutado',
  contested: 'Em conflito',
  conditional: 'Com ressalva',
  unknown: 'Sem prova',
}

const GAP_LABELS = {
  'no-evidence': 'sem fonte',
  'need-two-sources': 'faltam 2 fontes distintas para comparar',
  expired: 'fonte vencida',
  'low-authority': 'apenas citação de canal',
  conflict: 'fontes em conflito',
  'unverified-source': 'fonte não conferida nesta conversa',
}

function escapeMarkdownText(text) {
  return String(text)
    .replace(/[\r\n]+/gu, ' ')
    .replace(/[\\`*_[\]<>#|]/gu, (char) => `\\${char}`)
}

export function evidenceCheckToMarkdown(block) {
  const evaluated = evaluateEvidenceCheck(block.props, { asOf: new Date().toISOString() })
  const heading = escapeMarkdownText(evaluated.title ?? 'Conferência de fontes')
  const lines = [`**${heading}** — ${DECISION_LABELS[evaluated.overall]}`]

  for (const claim of evaluated.claims) {
    const label = DECISION_LABELS[claim.decision]
    const refs =
      claim.evidence.length > 0
        ? ` (${claim.evidence.map((ref) => `#${ref.sourceId}`).join(', ')})`
        : ''
    const note = claim.note ? ` — ${escapeMarkdownText(claim.note)}` : ''
    lines.push(`- [${label}] ${escapeMarkdownText(claim.text)}${refs}${note}`)
  }

  if (evaluated.sources.length > 0) {
    lines.push('', 'Fontes:')
    for (const source of evaluated.sources) {
      const flags = []
      if (source.quoted || source.kind === 'quoted') flags.push('citação')
      if (source.expiresAt) flags.push(`validade: ${escapeMarkdownText(source.expiresAt)}`)
      const suffix = flags.length > 0 ? ` (${flags.join(', ')})` : ''
      lines.push(`- [${source.id}] ${escapeMarkdownText(source.title)}${suffix}`)
    }
  }

  if (evaluated.gaps && evaluated.gaps.length > 0) {
    lines.push('', 'Pendências:')
    for (const gap of evaluated.gaps) {
      lines.push(`- ${escapeMarkdownText(gap.text)}: ${GAP_LABELS[gap.reason]}`)
    }
  }

  return lines.join('\n')
}

export const evidenceCheckBlockSpec = Object.freeze({
  type: 'evidence-check',
  version: 1,
  schema: evidenceCheckPropsSchema,
  toMarkdown: evidenceCheckToMarkdown,
  authoritativeFallback: true,
  limits: EVIDENCE_CHECK_LIMITS,
})

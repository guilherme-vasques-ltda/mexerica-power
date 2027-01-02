// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Pure exact-label matching and single-observation cache for macOS OCR label clicks.
// Portions inspired by Nafis OpenSkydive (MIT) ExactLabel.swift and Valen control-index (Apache-2.0);
// rewritten from scratch for Mexerica Skyberga Quick.
import { isBounds } from '../../../../../../packages/skyberga/src/v1.2.ts'
import { QUICK_LIMITS } from '../../../../../../packages/skyberga/src/quick.ts'

import type { Bounds } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { QuickErrorCode } from '../../../../../../packages/skyberga/src/quick.ts'
import type { LabelRoleHint } from './instant.ts'

export type OcrLabel = {
  text: string
  role?: string
  rect: Bounds
  windowId: number
  confidence?: number
}

export type LabelMatchResult =
  | { ok: true; label: OcrLabel; exactTextMatch: boolean }
  | {
      ok: false
      error: Extract<QuickErrorCode, 'quick_target_missing' | 'quick_ambiguous'>
      count: number
    }

const CONTROL_ROLES = new Set([
  'axbutton',
  'axcheckbox',
  'axradiobutton',
  'axpopupbutton',
  'axmenubutton',
  'axmenuitem',
  'axtab',
  'axlink',
  'axtoggle',
  'axtoolbarbutton',
  'button',
  'tab',
  'menu',
  'link',
])

const ROLE_HINT_MATCH: Readonly<Record<LabelRoleHint, readonly string[]>> = Object.freeze({
  button: [
    'axbutton',
    'axcheckbox',
    'axradiobutton',
    'axpopupbutton',
    'axmenubutton',
    'axtoggle',
    'button',
  ],
  tab: ['axtab', 'axradiobutton', 'tab'],
  menu: ['axmenuitem', 'axmenubutton', 'axpopupbutton', 'menu'],
  link: ['axlink', 'link'],
})

const nfkc = (value: string) => value.normalize('NFKC').replace(/\s+/g, ' ').trim()

const fold = (value: string) =>
  nfkc(value)
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false
  const proto: unknown = Object.getPrototypeOf(value)

  return proto === Object.prototype || proto === null
}

/** Validates and normalizes raw label output from the local OCR helper. */
export function validateOcrLabels(value: unknown, expectedWindowId: number): OcrLabel[] | null {
  if (!Array.isArray(value) || value.length > QUICK_LIMITS.ocrMaxLabels) return null
  if (!Number.isSafeInteger(expectedWindowId) || expectedWindowId <= 0) return null
  const out: OcrLabel[] = []

  for (const item of value) {
    if (!isPlainRecord(item)) return null
    if (typeof item.text !== 'string') return null
    const text = nfkc(item.text)

    if (!text || text.length > QUICK_LIMITS.ocrMaxTextChars) return null
    if (!isBounds(item.rect)) return null
    const { width, height } = item.rect

    if (width > 8192 || height > 8192) return null
    const winId = item.windowId === undefined ? expectedWindowId : item.windowId

    if (winId !== expectedWindowId) return null
    if (item.role !== undefined && (typeof item.role !== 'string' || item.role.length > 64))
      return null
    if (
      item.confidence !== undefined &&
      (typeof item.confidence !== 'number' ||
        !Number.isFinite(item.confidence) ||
        item.confidence < 0 ||
        item.confidence > 1)
    )
      return null
    out.push({
      text,
      rect: { ...item.rect },
      windowId: expectedWindowId,
      ...(item.role ? { role: item.role.trim() } : {}),
      ...(item.confidence !== undefined ? { confidence: item.confidence } : {}),
    })
  }

  return out
}

function isControlRole(role?: string): boolean {
  return typeof role === 'string' && CONTROL_ROLES.has(role.trim().toLowerCase())
}

function matchesRoleHint(role: string | undefined, hint: LabelRoleHint): boolean {
  if (!role) return false

  return ROLE_HINT_MATCH[hint].includes(role.trim().toLowerCase())
}

/**
 * Matches a single spoken/typed phrase against visible window labels without guessing.
 * - Case/diacritic folding is used to detect ambiguity across labels.
 * - Quoted queries require exact NFKC text match (preserving case/diacritics).
 * - Single-character labels only match when unique and backed by a known control role.
 */
export function matchExactLabel(
  labels: readonly OcrLabel[],
  query: string,
  options: { quoted?: boolean; roleHint?: LabelRoleHint } = {},
): LabelMatchResult {
  const normalizedQuery = nfkc(query)
  const foldedQuery = fold(normalizedQuery)

  if (!foldedQuery || foldedQuery.length > QUICK_LIMITS.ocrMaxTextChars) {
    return { ok: false, error: 'quick_target_missing', count: 0 }
  }

  // Always check folded collisions across the entire window first.
  const foldedMatches = labels.filter((item) => fold(item.text) === foldedQuery)

  if (foldedMatches.length === 0) {
    return { ok: false, error: 'quick_target_missing', count: 0 }
  }
  if (foldedMatches.length > 1) {
    // Only disambiguate via roleHint if there is a unique matching role AND the user gave a hint.
    if (options.roleHint && !options.quoted) {
      const byRole = foldedMatches.filter((item) => matchesRoleHint(item.role, options.roleHint!))

      if (byRole.length === 1) {
        const chosen = byRole[0]!

        if (normalizedQuery.length === 1 && !isControlRole(chosen.role)) {
          return { ok: false, error: 'quick_ambiguous', count: foldedMatches.length }
        }

        return { ok: true, label: chosen, exactTextMatch: nfkc(chosen.text) === normalizedQuery }
      }
    }

    return { ok: false, error: 'quick_ambiguous', count: foldedMatches.length }
  }

  const candidate = foldedMatches[0]!
  const exactTextMatch = nfkc(candidate.text) === normalizedQuery

  if (options.quoted && !exactTextMatch) {
    return { ok: false, error: 'quick_target_missing', count: 0 }
  }
  if (normalizedQuery.length === 1 && !isControlRole(candidate.role)) {
    return { ok: false, error: 'quick_ambiguous', count: 1 }
  }

  return { ok: true, label: candidate, exactTextMatch }
}

export type LabelObservation = {
  observationId: string
  windowId: number
  appPid: number
  surfaceIdentity: string
  labels: readonly OcrLabel[]
}

/** Single-observation label cache. Invalidated on any click, key, scroll, mode change, or Stop. */
export function createLabelCache() {
  let current: LabelObservation | null = null

  return {
    get(target: {
      windowId: number
      appPid: number
      surfaceIdentity: string
    }): LabelObservation | null {
      if (
        !current ||
        current.windowId !== target.windowId ||
        current.appPid !== target.appPid ||
        current.surfaceIdentity !== target.surfaceIdentity
      )
        return null

      return current
    },
    set(observation: LabelObservation) {
      current = {
        ...observation,
        labels: observation.labels.map((item) => ({ ...item, rect: { ...item.rect } })),
      }
    },
    invalidate() {
      current = null
    },
  }
}

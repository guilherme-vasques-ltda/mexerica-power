// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Pure deterministic rules for step/goal verification: conservative "Save" receipt check,
// visible error contradiction detection, and unexpected modal/window-resize anomaly detection.
// Screen text is strictly treated as untrusted data, never as an instruction.
import type { Bounds, ObservedSummary } from '../../../../../../packages/skyberga/src/v1.5.ts'

export type WindowAnomaly = 'unexpected_modal' | 'window_resized'

export type VerificationActionKind = 'click' | 'type_text' | 'key' | 'scroll' | 'other'

export type VerificationEvidence = {
  captureOk: boolean
  treeTexts?: readonly string[]
  beforeGrid?: Uint8Array | null
  afterGrid?: Uint8Array | null
  frameBounds?: Bounds | null
  beforeWindowBounds?: Bounds | null
  afterWindowBounds?: Bounds | null
  beforeModalOpen?: boolean
  afterModalOpen?: boolean
  observedSummary?: ObservedSummary
  actionKind?: VerificationActionKind
}

export type WindowStateSnapshot = {
  bounds?: Bounds | null
  modalOpen?: boolean
}

const SAVE_GOAL_WORDS = new Set([
  'save',
  'saving',
  'saved',
  'salvar',
  'salva',
  'salve',
  'salvando',
  'guardar',
  'gravar',
])

const SAVE_RECEIPT_EXACT = new Set([
  'saved',
  'salvo',
  'salva',
  'salvos',
  'salvas',
  'guardado',
  'gravado',
  'changes saved',
  'all changes saved',
  'saved successfully',
  'file saved',
  'document saved',
  'alteracoes salvas',
  'todas as alteracoes salvas',
  'salvo com sucesso',
  'arquivo salvo',
  'documento salvo',
  'alteracao salva',
])

const SAVE_RECEIPT_PREFIXES = [
  'saved ',
  'saved:',
  'saved.',
  'saved!',
  'salvo ',
  'salvo:',
  'salvo.',
  'salvo!',
  'salva ',
  'salva:',
  'changes saved',
  'all changes saved',
  'alteracoes salvas',
  'salvo com sucesso',
  'saved successfully',
  'saved at ',
  'saved to ',
  'saved in ',
  'salvo em ',
  'salvo as ',
  'salva em ',
]

const NEGATIVE_SAVE_FRAGMENTS = [
  'unsaved',
  'not saved',
  'failed to save',
  'could not save',
  'cannot save',
  'unable to save',
  'save failed',
  'error saving',
  'nao salvo',
  'nao foi salvo',
  'nao salva',
  'erro ao salvar',
  'falha ao salvar',
  'nao foi possivel salvar',
]

const VISIBLE_ERROR_FRAGMENTS = [
  'error',
  'erro',
  'failed',
  'falhou',
  'falha ao',
  'falha no',
  'falha na',
  'could not',
  'nao foi possivel',
  'unable to',
  'cannot ',
  'denied',
  'recusado',
  'negado',
  'invalid',
  'invalido',
  'invalida',
  'not saved',
  'nao salvo',
  'nao foi salvo',
  'unsaved',
  'something went wrong',
  'algo deu errado',
]

const SAVE_BUTTON_EXACT = new Set([
  'save',
  'save...',
  'salvar',
  'salvar...',
  'save as',
  'salvar como',
])

/** NFKC + lowercase + accent stripping + collapsed spaces for deterministic matching only. */
export function normalizeScreenText(raw: string): string {
  return raw
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/gu, ' ')
    .trim()
}

function wordsOf(text: string): string[] {
  return normalizeScreenText(text)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
}

/** True when the user's goal asks to save a document, form, or settings. */
export function isSaveGoal(goal: string): boolean {
  if (typeof goal !== 'string' || goal.trim().length === 0) return false

  return wordsOf(goal).some((word) => SAVE_GOAL_WORDS.has(word))
}

function isNegativeSaveText(normalized: string): boolean {
  return NEGATIVE_SAVE_FRAGMENTS.some((fragment) => normalized.includes(fragment))
}

/**
 * Conservative "Save" receipt check.
 * A bare "Save"/"Salvar" button label or filled input NEVER qualifies as a save receipt;
 * an explicit visible confirmation/status (e.g., "Saved", "Salvo", "Salvo em...") is required.
 */
export function hasSaveReceipt(texts: readonly string[] | undefined): boolean {
  if (!texts || texts.length === 0) return false
  let sawReceipt = false

  for (const raw of texts) {
    if (typeof raw !== 'string') continue
    const normalized = normalizeScreenText(raw)

    if (!normalized) continue
    if (isNegativeSaveText(normalized)) return false
    if (SAVE_BUTTON_EXACT.has(normalized)) continue
    if (
      SAVE_RECEIPT_EXACT.has(normalized) ||
      SAVE_RECEIPT_PREFIXES.some((prefix) => normalized.startsWith(prefix))
    ) {
      sawReceipt = true
    }
  }

  return sawReceipt
}

/** True when a bare Save/Salvar button is still visible without confirmation. */
export function hasSaveButtonVisible(texts: readonly string[] | undefined): boolean {
  if (!texts || texts.length === 0) return false

  return texts.some(
    (raw) => typeof raw === 'string' && SAVE_BUTTON_EXACT.has(normalizeScreenText(raw)),
  )
}

/** True when visible screen text or an unexpected error modal indicates a failure/contradiction. */
export function hasVisibleError(
  texts: readonly string[] | undefined,
  errorModalOpen = false,
): boolean {
  if (errorModalOpen) return true
  if (!texts || texts.length === 0) return false

  for (const raw of texts) {
    if (typeof raw !== 'string') continue
    const normalized = normalizeScreenText(raw)

    if (!normalized) continue
    if (VISIBLE_ERROR_FRAGMENTS.some((fragment) => normalized.includes(fragment))) {
      return true
    }
  }

  return false
}

/** Detects unexpected modal dialog appearance or target window resize (> 1 pt). */
export function detectWindowAnomaly(
  before: WindowStateSnapshot | undefined,
  after: WindowStateSnapshot | undefined,
): WindowAnomaly | null {
  if (after?.modalOpen === true && before?.modalOpen !== true) {
    return 'unexpected_modal'
  }
  if (before?.bounds && after?.bounds) {
    const dw = Math.abs(before.bounds.width - after.bounds.width)
    const dh = Math.abs(before.bounds.height - after.bounds.height)

    if (dw > 1 || dh > 1) return 'window_resized'
  }

  return null
}

/** Matches expected text in the target window's AX/OCR tree (NFKC, inert data comparison). */
export function treeContainsText(
  texts: readonly string[] | undefined,
  expected: string,
  caseSensitive = false,
): boolean {
  if (!texts || texts.length === 0) return false
  const needle = caseSensitive ? expected.normalize('NFKC').trim() : normalizeScreenText(expected)

  if (!needle) return false

  for (const raw of texts) {
    if (typeof raw !== 'string') continue
    const haystack = caseSensitive ? raw.normalize('NFKC') : normalizeScreenText(raw)

    if (haystack.includes(needle)) return true
  }

  return false
}

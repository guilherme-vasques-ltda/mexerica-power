// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { parseAtlasError } from '../../../api/errors.ts'
import { t } from '../../../i18n/index.ts'

import type { WorktreePublishStep } from '../contract.ts'

export type StepState = 'pending' | 'active' | 'done' | 'stopped'
type ErrorKind =
  | 'secret-files'
  | 'selection-changed'
  | 'selection-outside-folder'
  | 'not-github'
  | 'unsafe-config'
  | 'auth'
  | 'rejected'
  | 'network'
  | 'cancelled'
  | 'unknown'
export type PublishError = { kind: ErrorKind; files?: string[]; step: WorktreePublishStep }

export const STEPS: WorktreePublishStep[] = ['commit', 'push', 'review']
export const LABELS: Record<WorktreePublishStep, () => string> = {
  commit: () => t('Saving|publish'),
  push: () => t('Sending|publish'),
  review: () => t('Opening review'),
}
export const STATES: Record<StepState, () => string> = {
  pending: () => t('Waiting|publish'),
  active: () => t('In progress|publish'),
  done: () => t('Done|publish'),
  stopped: () => t('Stopped|publish'),
}
const KINDS: Record<string, ErrorKind> = {
  'secret-files': 'secret-files',
  'selection-changed': 'selection-changed',
  'selection-outside-folder': 'selection-outside-folder',
  'not-github': 'not-github',
  'unsafe-config': 'unsafe-config',
  auth: 'auth',
  rejected: 'rejected',
  network: 'network',
  cancelled: 'cancelled',
  'not-found': 'auth',
}

export function readError(error: unknown): { kind: ErrorKind; files?: string[] } {
  const parsed = parseAtlasError(error)
  const kind = parsed.code ? (KINDS[parsed.code] ?? 'unknown') : 'unknown'
  const files =
    parsed.details &&
    typeof parsed.details === 'object' &&
    'files' in parsed.details &&
    Array.isArray(parsed.details.files)
      ? parsed.details.files.filter((item): item is string => typeof item === 'string')
      : undefined

  return files ? { kind, files } : { kind }
}

export function errorText(error: PublishError) {
  if (error.kind === 'secret-files' && error.step === 'push')
    return t('Sending stopped. Check saved versions of {files} for confidential information.', {
      files: (error.files ?? []).join(', '),
    })
  if (error.kind === 'secret-files')
    return t(
      'Some files look like secrets and were not saved: {files}. Add them to .gitignore and try again.',
      { files: (error.files ?? []).join(', ') },
    )
  if (error.kind === 'not-github') return t('This folder is not connected to a GitHub repository.')
  if (error.kind === 'unsafe-config')
    return t(
      'This repository has Git settings that could send your access elsewhere. Remove them and try again.',
    )
  if (error.kind === 'auth')
    return t(
      "Your GitHub account can't send to this repository. Check the connection in GitHub settings.",
    )
  if (error.kind === 'rejected') return t('The branch changed on GitHub. Update it before sending.')
  if (error.kind === 'selection-changed')
    return t('The isolated copy changed while you confirmed. Check it and try again.')
  if (error.kind === 'selection-outside-folder')
    return t('Remove files outside this folder from your Git selection, then check again.')
  if (error.kind === 'network')
    return t("Couldn't reach GitHub. Check your connection and try again.")
  if (error.kind === 'cancelled')
    return t('Stopped at {step}. What was already saved stays on this computer.', {
      step: LABELS[error.step](),
    })

  return t("Couldn't save and send the changes. Try again.")
}

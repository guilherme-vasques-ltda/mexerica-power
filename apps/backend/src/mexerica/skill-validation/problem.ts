import { AppError } from '@/lib/errors'

import type { ScanFailure, SkillScan } from './scan'

const COPY = {
  scan_blocked: 'This skill did not pass the check. Fix it at the source and try again.',
  scan_review: 'This skill needs changes. Fix it at the source and try again.',
  scan_incomplete:
    'This skill could not be checked and is unavailable. Check that its files are text.',
}

function scanCode(outcome: ScanFailure['outcome']): keyof typeof COPY {
  if (outcome === 'block') return 'scan_blocked'
  if (outcome === 'review') return 'scan_review'

  return 'scan_incomplete'
}

export function scanProblem(outcome: ScanFailure['outcome']) {
  const code = scanCode(outcome)

  return { code, message: COPY[code] }
}

export function scanProblemError(problem: { code: string }) {
  if (Object.hasOwn(COPY, problem.code))
    return new AppError(409, problem.code, COPY[problem.code as keyof typeof COPY])

  return new AppError(409, 'skill_not_installable', 'This skill cannot be installed.')
}

export function isSkillScanRefusal(error: unknown): boolean {
  return error instanceof AppError && Object.hasOwn(COPY, error.code)
}

export function requireSkillPass(
  scan: SkillScan,
): asserts scan is SkillScan & { outcome: 'pass'; digest: string } {
  if (scan.outcome !== 'pass') throw scanProblemError(scanProblem(scan.outcome))
}

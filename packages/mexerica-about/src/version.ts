const versionPattern = /^\d{1,9}(?:\.\d{1,9}){0,3}(?:-[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*)?/u

export function aboutVersion(value: unknown): string | null {
  return typeof value === 'string' &&
    value !== '' &&
    value.length <= 64 &&
    versionPattern.exec(value)?.[0] === value
    ? value
    : null
}

export type AboutActionResult = 'done' | 'unavailable' | 'failed'

export async function runAboutAction(
  value: string | null | undefined,
  action: ((value: string) => void | Promise<void>) | undefined,
): Promise<AboutActionResult> {
  if (!value) return 'unavailable'
  if (!action) return 'failed'
  try {
    await action(value)
    return 'done'
  } catch {
    return 'failed'
  }
}

export function copyAboutVersion(
  value: unknown,
  write: ((value: string) => void | Promise<void>) | undefined,
): Promise<AboutActionResult> {
  return runAboutAction(aboutVersion(value), write)
}

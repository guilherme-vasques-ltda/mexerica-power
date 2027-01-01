// The limits of a deliverable and the checks of its folder and link, before a value leaves the app.
export const DELIVERABLE_LIMITS = {
  title: 120,
  contentBytes: 200 * 1024,
  folderDepth: 3,
  folderPart: 64,
  link: 2_048,
} as const

const PART = /^[^/\\\p{Cc}]+$/u

export const isFolder = (value: string): boolean =>
  value === '' ||
  (value.split('/').length <= DELIVERABLE_LIMITS.folderDepth &&
    value
      .split('/')
      .every(
        (part) =>
          part.length <= DELIVERABLE_LIMITS.folderPart &&
          part.trim() === part &&
          PART.test(part) &&
          part !== '.' &&
          part !== '..',
      ))

export const isWebLink = (value: string): boolean => {
  if (value.length > DELIVERABLE_LIMITS.link) return false
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}

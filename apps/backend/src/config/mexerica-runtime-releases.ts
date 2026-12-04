import { optional } from './env'

export const MEXERICA_RELEASES_REPOSITORY = 'guilherme-vasques-ltda/mexerica-power'
export const MEXERICA_RUNTIME_IMAGE_REPOSITORY = 'ghcr.io/guilherme-vasques-ltda/mexerica-runtime'

const GITHUB_REPOSITORY = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/u
const REGISTRY_HOST = /^[a-z0-9]+(?:[.-][a-z0-9]+)*(?::\d{1,5})?$/u
const IMAGE_PATH_PART = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/u
const IMAGE_REPOSITORY = {
  test(value: string) {
    const [host = '', ...path] = value.split('/')

    return (
      REGISTRY_HOST.test(host) &&
      path.length > 0 &&
      path.every((part) => IMAGE_PATH_PART.test(part))
    )
  },
}

function checked(
  key: string,
  value: string | undefined,
  fallback: string,
  pattern: { test(value: string): boolean },
  shape: string,
): string {
  value ??= fallback

  if (!pattern.test(value)) throw new TypeError(`${key} must look like ${shape}`)

  return value
}

/**
 * Where runtime and CLI releases come from: the GitHub repository whose releases
 * (runtime-vX.Y.Z, cli-vX.Y.Z) the backend reads, and the image repository a
 * runtime release must advertise. Both default to the Mexerica ones.
 */
export function mexericaRuntimeReleasesConfig() {
  return {
    releasesRepository: checked(
      'MEXERICA_RELEASES_REPOSITORY',
      optional('MEXERICA_RELEASES_REPOSITORY'),
      MEXERICA_RELEASES_REPOSITORY,
      GITHUB_REPOSITORY,
      'owner/name',
    ),
    runtimeImageRepository: checked(
      'MEXERICA_RUNTIME_IMAGE_REPOSITORY',
      optional('MEXERICA_RUNTIME_IMAGE_REPOSITORY'),
      MEXERICA_RUNTIME_IMAGE_REPOSITORY,
      IMAGE_REPOSITORY,
      'registry.example/owner/name',
    ),
    /** Read-only GitHub token for a private releases repository; unset reads anonymously. */
    releasesToken: optional('MEXERICA_RELEASES_TOKEN') ?? '',
  }
}

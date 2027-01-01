import { fillText } from '../../src/i18n/languages.ts'
import { brandText } from '../../src/mexerica/brand.ts'
import {
  ACCESSIBILITY_REQUIRED,
  SHARING_STOPPED,
  PILOT_SCREEN_RECORDING_REQUIRED,
  SCREEN_RECORDING_REQUIRED,
  desktopPermissionText,
} from '../../src/mexerica/desktop-permissions.ts'
import { atlasErrorInfo, buildAtlasError } from '../atlas/error.ts'
import { t } from '../main/i18n.ts'

export function screenHostPermissionError(
  exitCode: number | null,
  privatePilot = false,
): Error | undefined {
  const code =
    exitCode === 3
      ? SHARING_STOPPED
      : exitCode === 20
        ? privatePilot
          ? PILOT_SCREEN_RECORDING_REQUIRED
          : SCREEN_RECORDING_REQUIRED
        : exitCode === 21
          ? ACCESSIBILITY_REQUIRED
          : undefined

  if (code) return new Error(`${desktopPermissionText(code, fillText)} [${code}]`)
}

export function localizeDesktopOpenError(error: unknown): unknown {
  const { code, message } = atlasErrorInfo(error)

  if (code !== 'agent_instance_failed') return error

  const permission = [
    SCREEN_RECORDING_REQUIRED,
    PILOT_SCREEN_RECORDING_REQUIRED,
    ACCESSIBILITY_REQUIRED,
    SHARING_STOPPED,
  ].find((key) => message.endsWith(` [${key}]`))
  const description = desktopPermissionText(permission, t)

  if (description)
    return buildAtlasError(
      description,
      permission === PILOT_SCREEN_RECORDING_REQUIRED ? SCREEN_RECORDING_REQUIRED : permission,
    )

  const branded = brandText(message)

  return branded === message ? error : buildAtlasError(branded, code)
}

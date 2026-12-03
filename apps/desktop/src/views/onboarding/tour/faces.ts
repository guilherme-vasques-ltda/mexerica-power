// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  MEXERIQUINHA_DEFAULTS,
  mexeriquinhaArt,
  mexeriquinhaUrl,
} from '../../../mexerica/mexeriquinhas'

/** Every face the tour offers, by role id ("codaba"): the Mexeriquinhas a new Bot may get. */
export const FACES: readonly string[] = MEXERIQUINHA_DEFAULTS

/** The demo Bots keep their names; their faces are Mexeriquinhas from the defaults. */
export const FRIDA_FACE = 'pincelima'
export const LEONARDO_FACE = 'futurango'

/** A face's still picture, at the file that stays sharp in a `box`-px square. */
export const faceSrc = (face: string, box: number) =>
  mexeriquinhaUrl(mexeriquinhaArt(face, face), 'livre-1', box)

/** A face for anyone who did not pick one; only for looks, so any spread will do. */
export function randomFace(): string {
  const [value = 0] = crypto.getRandomValues(new Uint32Array(1))

  return FACES[value % FACES.length] ?? FACES[0] ?? ''
}

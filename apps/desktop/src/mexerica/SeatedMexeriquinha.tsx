import { twMerge } from 'tailwind-merge'

import { MexeriquinhaImage } from './MexeriquinhaImage'

const SIZE = 104

/**
 * A Mexeriquinha sitting on the top edge of the box it is placed in, legs over the front, blinking now and
 * then. The box needs `relative` (or `fixed`) and room for the legs above its text.
 */
export function SeatedMexeriquinha({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={twMerge('pointer-events-none absolute select-none', className)}
      style={{ width: SIZE, height: SIZE, top: -SIZE * 0.885 }}
    >
      <MexeriquinhaImage art="base" state="livre" animate size={SIZE} className="size-full" />
      <img
        data-public-media=""
        src="/mexerica/login/mexeriquinha-pernas.webp"
        alt=""
        draggable={false}
        className="absolute inset-x-0 w-full"
        style={{ top: SIZE * (392 / 512) }}
      />
    </div>
  )
}

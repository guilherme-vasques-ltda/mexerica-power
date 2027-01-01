import mintlify from './mintlify.png?url'

/** Mintlify's mark, from its own site (ORIGEM.md). */
export function MintlifyLogo({ size = 20 }: { size?: number }) {
  return (
    <img
      data-public-media=""
      src={mintlify}
      alt=""
      width={size}
      height={size}
      className="flex-none rounded-[4px] object-contain"
      draggable={false}
    />
  )
}

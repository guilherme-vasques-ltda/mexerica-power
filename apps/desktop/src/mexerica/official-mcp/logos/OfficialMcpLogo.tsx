// Each card's mark, from the provider's own site; where each one came from is in ORIGEM.md.
import bling from './bling.png?url'
import clerk from './clerk.png?url'
import confluence from './confluence.svg?url'
import googlesheets from './googlesheets.svg?url'
import conty from './conty.png?url'
import dinzo from './dinzo.png?url'
import helium10 from './helium10.png?url'
import higgsfield from './higgsfield.png?url'
import himetrica from './himetrica.png?url'
import junglescout from './junglescout.svg?url'
import keepa from './keepa.png?url'
import monid from './monid.png?url'
import neonDark from './neon-dark.svg?url'
import neon from './neon-light.svg?url'
import otto from './otto.png?url'
import rankagents from './rankagents.png?url'
import titanos from './titanos.png?url'
import trello from './trello.svg?url'
import treg from './treg.png?url'
import visor from './visor.png?url'

import type { OfficialMcpId } from '../../../../shared/mexerica/official-mcp'

const LOGOS: Record<OfficialMcpId, string> = {
  titanos,
  otto,
  visor,
  higgsfield,
  helium10,
  junglescout,
  conty,
  himetrica,
  dinzo,
  keepa,
  confluence,
  googlesheets,
  rankagents,
  bling,
  monid,
  clerk,
  neon,
  trello,
  treg,
}

/** The provider's own file for a dark background, when it asks for another one there. */
const DARK: Partial<Record<OfficialMcpId, string>> = { neon: neonDark }

/** Black marks on white: drawn light on the dark theme. */
const MONO = new Set<OfficialMcpId>(['titanos'])

export function OfficialMcpLogo({ id, size = 20 }: { id: OfficialMcpId; size?: number }) {
  const dark = DARK[id]
  const image = (src: string, theme: string) => (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      className={`flex-none rounded-[4px] object-contain${theme}`}
      draggable={false}
    />
  )

  if (!dark) return image(LOGOS[id], MONO.has(id) ? ' dark:invert' : '')

  return (
    <>
      {image(LOGOS[id], ' dark:hidden')}
      {image(dark, ' hidden dark:block')}
    </>
  )
}

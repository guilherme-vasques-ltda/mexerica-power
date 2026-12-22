// Each card's mark, from the provider's own site; where each one came from is in ORIGEM.md.
import { officialMcpName } from '../../../../shared/mexerica/official-mcp'
import { ServiceLogo } from '../../composio/CatalogPicker'

import bling from './bling.png?url'
import helium10 from './helium10.png?url'
import higgsfield from './higgsfield.png?url'
import junglescout from './junglescout.svg?url'
import otto from './otto.png?url'
import rankagents from './rankagents.png?url'
import titanos from './titanos.png?url'
import visor from './visor.png?url'

import type { OfficialMcpId } from '../../../../shared/mexerica/official-mcp'

const LOGOS: Partial<Record<OfficialMcpId, string>> = {
  titanos,
  otto,
  visor,
  higgsfield,
  helium10,
  junglescout,
  rankagents,
  bling,
}

/** Black marks on white: drawn light on the dark theme. */
const MONO = new Set<OfficialMcpId>(['titanos'])

export function OfficialMcpLogo({ id, size = 20 }: { id: OfficialMcpId; size?: number }) {
  const logo = LOGOS[id]

  if (!logo)
    return <ServiceLogo service={{ name: officialMcpName(id), logoUrl: null }} size={size} />

  return (
    <img
      src={logo}
      alt=""
      width={size}
      height={size}
      className={`flex-none rounded-[4px] object-contain${MONO.has(id) ? ' dark:invert' : ''}`}
      draggable={false}
    />
  )
}

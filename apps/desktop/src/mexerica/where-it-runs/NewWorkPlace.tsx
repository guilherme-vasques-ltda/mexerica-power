// Draft for the pictures of stage 2: where a new Trabalho runs, chosen in its message box.
import { ChevronRight, Cloud, Laptop, Monitor, Shuffle } from 'lucide-react'
import { useState } from 'react'

import { AgentProviderIcon } from '../../components/agent/panel/icons'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSubmenu,
  MenuSubmenuTrigger,
  MenuTrigger,
} from '../../components/ui/menu'

import type { AgentProvider } from '../../types/runtime'

type Ai = { provider: AgentProvider; name: string; note?: string; connect?: string }
export type DraftPlace = {
  id: string
  name: string
  note?: string
  icon: 'cloud' | 'this' | 'other'
  off?: boolean
  ais: Ai[]
}

const ICON = { cloud: Cloud, this: Laptop, other: Monitor }

export function NewWorkPlace({ places }: { places: DraftPlace[] }) {
  const [picked, pick] = useState<{ place: DraftPlace; ai: Ai }>()
  const Icon = picked ? ICON[picked.place.icon] : Shuffle

  return (
    <Menu>
      <MenuTrigger
        data-onde
        className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-[12px] text-secondary hover:bg-state-hover hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus"
      >
        <Icon aria-hidden className="size-3.5 shrink-0 text-action-primary" />
        {picked?.place.name ?? 'Automático: Nuvem'}
      </MenuTrigger>
      <MenuContent side="bottom" className="w-64">
        <MenuItem
          icon={<Shuffle className="size-3.5" />}
          selected={!picked}
          onClick={() => pick(undefined)}
        >
          Automático
          <span className="block text-[11px] text-tertiary">Nuvem enquanto houver horas, depois seus computadores</span>
        </MenuItem>
        <MenuSeparator />
        {places.map((place) => {
          const PlaceIcon = ICON[place.icon]
          const text = (
            <>
              <span className="block truncate">{place.name}</span>
              {place.note && (
                <span className="block text-[11px] text-tertiary">{place.note}</span>
              )}
            </>
          )

          return place.off ? (
            <MenuItem key={place.id} unavailable icon={<PlaceIcon className="size-3.5" />}>
              {text}
            </MenuItem>
          ) : (
            <MenuSubmenu key={place.id}>
              <MenuSubmenuTrigger
                icon={<PlaceIcon className="size-3.5" />}
                chevron={<ChevronRight className="size-3" />}
              >
                {text}
              </MenuSubmenuTrigger>
              <MenuContent className="w-72">
                {place.ais.map((ai) => (
                  <MenuItem
                    key={ai.name}
                    icon={<AgentProviderIcon provider={ai.provider} className="size-3.5" />}
                    selected={picked?.place === place && picked.ai === ai}
                    onClick={() => pick({ place, ai })}
                  >
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1">
                        {ai.name}
                        {ai.note && (
                          <span className="block text-[11px] text-tertiary">{ai.note}</span>
                        )}
                      </span>
                      {ai.connect && (
                        <span className="text-[12px] font-medium text-action-primary">
                          {ai.connect}
                        </span>
                      )}
                    </span>
                  </MenuItem>
                ))}
              </MenuContent>
            </MenuSubmenu>
          )
        })}
      </MenuContent>
    </Menu>
  )
}

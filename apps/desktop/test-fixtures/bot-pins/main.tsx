import { createElement, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

import '@fontsource-variable/nunito'
import '../../src/index.css'
import { SidebarBotPins } from '../../src/components/sidebar/SidebarBotPins'
import { BotSessionGroups } from '../../src/mexerica/home/BotSessionGroups'
import { applyEdit } from '../../src/mexerica/home/sections'

import type { Item } from '../../src/components/sidebar/types'
import type { BotSection, BotSectionsEdit } from '../../src/mexerica/home/sections'

const STORE = 'bot-pins-fixture'
const colors = ['#5aa9e6', '#f2c14e', '#e07a5f', '#81b29a']
const names = ['Mike', 'Titatinos', 'Berga', 'Luna']
const params = new URLSearchParams(location.search)
if (params.get('theme') === 'light') document.documentElement.classList.add('light')

type Saved = { pins: string[]; sections: BotSection[] }
const initial: Saved = {
  pins: ['b0', 'b1'],
  sections: [
    { id: 'x', name: 'X', collapsed: false, sessionIds: [] },
    { id: 'y', name: 'Y', collapsed: false, sessionIds: ['b3'] },
  ],
}
const load = (): Saved => {
  const raw = localStorage.getItem(STORE)

  return raw ? (JSON.parse(raw) as Saved) : initial
}
const noop = () => {}

function Fixture() {
  const [saved, setSaved] = useState<Saved>(load)

  useEffect(() => localStorage.setItem(STORE, JSON.stringify(saved)), [saved])
  const pinned = (item: Item) => saved.pins.includes(item.key.replace('agent-session:', ''))
  const bots: Item[] = names.map((label, i) => ({
    key: `agent-session:b${String(i)}`,
    label,
    enabled: true,
    bot: true,
    watching: false,
    iconNode: createElement('span', {
      style: {
        width: '100%',
        height: '100%',
        borderRadius: '50%',
        background: colors[i],
        display: 'block',
      },
    }),
  }))
  const toggle = (item: Item) => {
    const id = item.key.replace('agent-session:', '')

    setSaved((now) => ({
      ...now,
      pins: now.pins.includes(id) ? now.pins.filter((pin) => pin !== id) : [...now.pins, id],
    }))
  }
  const place = (item: Item, before: Item | null) => {
    const id = item.key.replace('agent-session:', '')
    const rest = saved.pins.filter((pin) => pin !== id)
    const at = before ? rest.indexOf(before.key.replace('agent-session:', '')) : -1

    rest.splice(at < 0 ? rest.length : at, 0, id)
    setSaved((now) => ({ ...now, pins: rest }))
  }
  const order = saved.pins.map((id) => `agent-session:${id}`)
  const pinnedBots = bots.filter(pinned)

  return createElement(
    'div',
    { style: { width: 248, padding: 8 }, className: 'bg-surface-base text-main' },
    createElement(
      SidebarBotPins,
      {
        bots,
        pinned,
        toggle,
        order,
        onPlace: place,
        onItemMenu: noop,
        onSelect: noop,
        teamId: 't1',
      },
      createElement(BotSessionGroups, {
        teamId: 't1',
        sections: [{ items: bots.filter((bot) => !pinned(bot)) }],
        listProps: {} as never,
        pinned: { items: pinnedBots, unpin: toggle },
        sessions: {
          sections: saved.sections,
          edit: (change: BotSectionsEdit) => {
            setSaved((now) => ({ ...now, sections: applyEdit(now.sections, change) }))

            return Promise.resolve()
          },
        },
      }),
    ),
  )
}

createRoot(document.getElementById('root')!).render(createElement(Fixture))

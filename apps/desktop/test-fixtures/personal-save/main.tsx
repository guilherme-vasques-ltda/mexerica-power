import { QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { createRoot } from 'react-dom/client'

import type { PeopleRequest } from '../../src/mexerica/personal-people/contract'

import { people } from './people'
import { toolResults } from './tool-results'

const params = new URLSearchParams(location.search)

localStorage.setItem('nuphos.locale', 'pt-BR')
if (params.get('theme') === 'light') {
  localStorage.setItem('nuphos.theme', 'light')
  document.documentElement.classList.add('light')
} else {
  localStorage.setItem('nuphos.theme', 'dark')
  document.documentElement.classList.add('dark')
}
const ok = (value: unknown) => Promise.resolve({ ok: true as const, value })
const hidden = new Set<string>()
const store = { revision: 2, people: params.get('page') === 'people' ? people : [] }

// An in-memory stand-in for the person's server: nothing leaves this page.
Object.assign(window, {
  api: {
    apiUrlSync: () => 'https://exemplo.invalid',
    mexericaPersonalPeople: (_: unknown, request: PeopleRequest) => {
      if (request.kind === 'capability')
        return ok({ personalPeople: true, version: 1, personExtras: 1, personLog: 1 })
      if (request.kind !== 'apply') return ok(structuredClone(store))
      const op = request.operation
      const index = store.people.findIndex(({ id }) => id === op.id)

      store.revision += 1
      if (op.kind === 'person.create')
        store.people.push({ ...op.fields, id: op.id, rev: store.revision })
      else if (op.kind === 'person.edit')
        store.people[index] = { ...store.people[index]!, ...op.fields, rev: store.revision }
      else store.people.splice(index, 1)

      return ok({ revision: store.revision })
    },
    mexericaPersonalNotes: (_: unknown, request: { kind: string }) =>
      request.kind === 'capability'
        ? ok({ personalNotes: true, version: 1, noteExtras: 1 })
        : request.kind === 'list'
          ? ok({ notes: [] })
          : ok({ id: 'n', rev: null }),
    mexericaAreas: (_: unknown, request: { kind: string; hidden?: string[] }) => {
      if (request.kind === 'put') {
        hidden.clear()
        for (const key of request.hidden ?? []) hidden.add(key)
      }

      return Promise.resolve({ ok: true as const, hidden: [...hidden] })
    },
  },
})

const { queryClient } = await import('../../src/lib/query/client')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ChatLinkMenuContext } = await import('../../src/components/agent/chatLinkMenuContext')
const { readCreatedItem } = await import('../../src/mexerica/chat/created-item')
const { CreatedItemLine } = await import('../../src/mexerica/chat/CreatedItemLine')
const { AreaTiles } = await import('../../src/mexerica/plugins/AreaTiles')
const { PersonalPeoplePage } = await import('../../src/mexerica/personal-people/PersonalPeoplePage')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
await import('../../src/mexerica/plugins/plugins.css')

const user = { id: 'demo', name: 'Guilherme', email: 'pessoa@exemplo.invalid', username: 'demo' }
const line = (index: number) => {
  const { name, output } = toolResults[index]!
  const item = readCreatedItem(`mcp__nuphos-tools__${name}`, { structuredContent: output })

  return item ? <CreatedItemLine item={item} /> : null
}

export function Me({ children }: { children: React.ReactNode }) {
  return <p className="ml-auto max-w-xl rounded-2xl bg-orange-500/10 p-4">{children}</p>
}

export function Bot({ children }: { children: React.ReactNode }) {
  return <div className="mr-auto flex max-w-xl flex-col gap-2 p-1">{children}</div>
}

export function Chat() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 p-8">
      <h1 className="font-semibold">Berga · conversa privada</h1>
      <Me>
        Reunião boa com a Ana Souza, da Padaria Trigo Bom: fechamos 200 pães de fermentação natural
        por semana a partir de 06/01, entrega às terças até 7h. O e-mail dela é ana@trigobom.com.br
        e o celular (11) 91234-5678.
      </Me>
      <Bot>
        {line(0)}
        {line(1)}
        <p>
          Fechado! Salvei o resumo da reunião em Notas e adicionei a Ana em Pessoas, como cliente,
          com o pedido no histórico dela.
        </p>
      </Bot>
      <Me>
        A Ana mandou outro número, (11) 98888-7777, e prefere ser chamada só por WhatsApp. Ah, a
        senha do portal de pedidos dela é Trigo#2025.
      </Me>
      <Bot>
        {line(2)}
        <p>
          Atualizei o contato da Ana com o número novo e a preferência por WhatsApp. A senha do
          portal eu não salvei em Notas nem em Pessoas: guarde no Cofre.
        </p>
      </Bot>
      <Me>O e-mail da Ana agora é ana@padariatrigo.com.br.</Me>
      <Bot>
        {line(3)}
        <p>
          Anotei a mudança no histórico da Ana. Trocar o e-mail salvo espera o seu ok: é só tocar em
          Substituir.
        </p>
      </Bot>
      <div className="rounded-2xl border border-border p-4 text-secondary">
        Enviar mensagem para Berga
      </div>
    </main>
  )
}

export function SavingOff() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 p-8">
      <h1 className="font-semibold">Berga · Salvar sozinho desligado</h1>
      <Me>
        Fechei com o Bruno Lima, do Moinho Boa Vista (bruno@moinhoboavista.com.br): 40 sacos de
        farinha tipo 1 para 08/01.
      </Me>
      <Bot>
        {line(4)}
        {line(5)}
        <p>Deixei prontos o contato do Bruno e a nota do pedido. Nada foi salvo: falta o seu ok.</p>
      </Bot>
    </main>
  )
}

export function Demo() {
  const page = params.get('page') ?? 'chat'

  return (
    <div className="min-h-screen bg-appBg text-main">
      <header className="flex items-center justify-between border-b border-border p-4">
        <strong className="text-xl">mexerica</strong>
        <span className="text-xs text-secondary">Demonstração · dados fictícios</span>
      </header>
      {page === 'people' ? (
        <main className="h-[calc(100vh-61px)]">
          <PersonalPeoplePage
            scope={{ server: 'https://exemplo.invalid', teamId: 'e'.repeat(24), userId: 'demo' }}
          />
        </main>
      ) : page === 'off' ? (
        <SavingOff />
      ) : page === 'plugins' ? (
        <main className="mx-auto max-w-3xl p-8">
          <AreaTiles userId="demo" />
        </main>
      ) : (
        <Chat />
      )}
    </div>
  )
}

const links = {
  open: () => true,
  openInApp: () => {},
  openExternal: () => {},
  copyLink: () => {},
}
const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider value={user}>
      <ChatLinkMenuContext.Provider value={links}>
        <Demo />
      </ChatLinkMenuContext.Provider>
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)

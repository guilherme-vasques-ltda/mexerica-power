// Drawing of "Notas por aplicativo" for approval, with made-up data. Nothing in the app uses it.
// ?theme=dark, ?state=list|empty|removed|edit|new|secret
import { MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import type { ReactNode } from 'react'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const state = params.get('state') ?? 'list'

localStorage.setItem('nuphos.locale', 'pt-BR')
document.documentElement.classList.add(theme)
await import('@fontsource-variable/nunito')
await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
document.documentElement.setAttribute('data-mexerica-style', 'classic')
const { SkybergaSettings } = await import('../../src/mexerica/skyberga/SkybergaSettings')
const { createMemorySettingsBridge } = await import('../../src/mexerica/skyberga/memory-settings')
const { Modal } = await import('../../src/components/Modal')
const { Button } = await import('../../src/components/ui/button')
const { IconButton } = await import('../../src/components/ui/icon-button')
const { fieldClass } = await import('../../src/components/ui/input-group')
const { Menu, MenuContent, MenuItem, MenuTrigger } = await import('../../src/components/ui/menu')
const { ModalBody, ModalFooter } = await import('../../src/mexerica/dialog/ModalLayout')
const { MexeriquinhaImage } = await import('../../src/mexerica/MexeriquinhaImage')

type Note = { app: string; text: string }

const MAIL = { app: 'Mail', text: 'Assine assim: Abraço, Ana.' }
const NOTES: Note[] = [
  { app: 'Calendário', text: 'Marque reuniões de 30 minutos, nunca antes das 9h.' },
  MAIL,
  { app: 'Slack', text: 'Escreva curto, sem emoji, e chame as pessoas pelo primeiro nome.' },
]
const BOX = 'rounded-xl border border-line-control/60 bg-surface/40'
const none = () => {}

function Row({ note, open }: { note: Note; open: boolean }) {
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="break-words text-[13px] text-main">{note.app}</div>
        <div className="mt-0.5 truncate text-[12px] text-tertiary">{note.text}</div>
      </div>
      <Menu modal={false} defaultOpen={open}>
        <MenuTrigger
          render={<IconButton label={`Mais opções: ${note.app}`} icon={<MoreHorizontal />} />}
        />
        <MenuContent align="end">
          <MenuItem icon={<Pencil size={14} />}>Editar</MenuItem>
          <MenuItem icon={<Trash2 size={14} />} destructive>
            Apagar
          </MenuItem>
        </MenuContent>
      </Menu>
    </li>
  )
}

function Notes() {
  const list = state === 'empty' ? [] : state === 'removed' ? NOTES.filter((n) => n !== MAIL) : NOTES
  const create = (
    <Button size="xs" variant="secondary">
      <Plus aria-hidden size={12} />
      Nova nota
    </Button>
  )

  return (
    <section id="notas" className="mt-8">
      <div className="mb-2 flex min-h-6 items-center justify-between gap-2">
        <h2 className="text-[13px] font-semibold text-main">Notas por aplicativo</h2>
        {list.length > 0 && create}
      </div>
      {list.length ? (
        <>
          <ul className={`divide-y divide-line-control/60 ${BOX}`}>
            {list.map((note) => (
              <Row key={note.app} note={note} open={state === 'menu' && note === MAIL} />
            ))}
          </ul>
          {state !== 'removed' && (
            <p className="mt-2 text-[12px] text-tertiary">
              A IA só recebe a nota do aplicativo que está em uso.
            </p>
          )}
        </>
      ) : (
        <div className={`flex items-center justify-between gap-4 px-4 py-3 ${BOX}`}>
          <div>
            <div className="text-[13px] text-main">Nenhuma nota</div>
            <div className="mt-0.5 text-[12px] text-tertiary">
              Diga como a Skyberga deve fazer em um aplicativo, como “assine assim” no Mail.
            </div>
          </div>
          {create}
        </div>
      )}
      {state === 'removed' && (
        <p role="status" className="mt-2 flex items-center gap-1 text-[12px] text-secondary">
          Apaguei a nota do Mail
          <Button size="xs" variant="ghost">
            Desfazer
          </Button>
        </p>
      )}
    </section>
  )
}

function Label({ children }: { children: ReactNode }) {
  return <span className="mb-1 block text-[12px] text-secondary">{children}</span>
}

function Editor() {
  const made = state === 'edit'
  const app = state === 'new' ? null : 'Mail'
  const [text, setText] = useState(
    made ? MAIL.text : state === 'secret' ? 'Assine assim: Abraço, Ana. A senha é Lua#4827' : '',
  )
  const problem = state === 'secret'

  return (
    <Modal
      open
      onClose={none}
      closeOnBackdrop={false}
      title={made ? 'Editar nota' : 'Nova nota'}
      width={480}
      focusFirstControl={false}
      footer={
        <ModalFooter
          status={
            made && (
              <Button size="sm" variant="ghost" className="-ms-2.5 text-status-danger">
                Apagar nota
              </Button>
            )
          }
        >
          <Button size="sm" variant="secondary">
            Cancelar
          </Button>
          <Button size="sm" disabled={!app || !text || problem}>
            Salvar
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody>
        <Label>Aplicativo</Label>
        <div className="flex min-h-8 items-center justify-between gap-3">
          <span className={app ? 'text-[13px] text-main' : 'text-[13px] text-tertiary'}>
            {app ?? 'Nenhum escolhido'}
          </span>
          <Button size="sm" variant="secondary">
            {app ? 'Trocar' : 'Escolher aplicativo'}
          </Button>
        </div>
        <label className="mt-4 block">
          <Label>O que fazer nele</Label>
          <textarea
            rows={3}
            value={text}
            placeholder="Por exemplo: assine “Abraço, Ana”"
            aria-invalid={problem || undefined}
            onChange={(event) => setText(event.target.value)}
            className={`${fieldClass} resize-none py-2 text-[13px]`}
          />
        </label>
        {problem && (
          <p role="alert" className="mt-1 text-[12px] leading-4 text-status-danger">
            Tem uma senha ou um código aqui. Tire essa parte para salvar.
          </p>
        )}
        <div className="mt-3 flex items-center gap-2">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-avatar-sand">
            <MexeriquinhaImage art="berga" state="livre" size={24} className="size-6 object-contain" />
          </span>
          <p className="text-[12px] leading-4 text-tertiary">
            A nota não muda o que eu pergunto antes de fazer.
          </p>
        </div>
      </ModalBody>
    </Modal>
  )
}

const bridge = createMemorySettingsBridge({ enabled: true, allowAct: true })
const request = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'bom dia',
  steps: [
    { action: 'open_app', app: 'Mail' },
    { action: 'open_app', app: 'Calendário' },
  ],
}
const saved = { on: true, vault: 'ready', list: [request], now: null, card: null, removed: null }
const requests = {
  onState: () => none,
  command: () => Promise.resolve({ ok: true, state: saved }),
}

createRoot(document.getElementById('root')!).render(
  <div className="flex min-h-screen bg-appBg text-main">
    <main className="m-2 flex-1 rounded-2xl border border-main bg-main">
      <div className="mx-auto max-w-[760px] px-8 py-8">
        <SkybergaSettings bridge={bridge} saved={requests as never} notes={<Notes />} />
      </div>
    </main>
    {['edit', 'new', 'secret'].includes(state) && <Editor />}
  </div>,
)

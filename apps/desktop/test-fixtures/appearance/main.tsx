// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Appearance and the base controls, with fictitious data, for the four theme results:
// ?theme=light|dark|system and ?style=classic.
import React from 'react'
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)

localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', params.get('theme') ?? 'dark')
if (params.get('style') === 'classic') localStorage.setItem('mexerica.style', 'classic')
else localStorage.removeItem('mexerica.style')

Object.assign(window, {
  api: {
    appGetAppIcon: () => Promise.resolve('padrao'),
    appSetAppIcon: () => Promise.resolve(),
    appSetNativeTheme: () => Promise.resolve(),
  },
})

const { applyStyle, readStyle } = await import('../../src/mexerica/theme/style')
const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { AppearanceSection } = await import('../../src/views/settings/personalSections')
const { Button } = await import('../../src/components/ui/button')
const { Checkbox } = await import('../../src/components/ui/checkbox')
const { Switch } = await import('../../src/components/ui/Switch')
const { AppSelect } = await import('../../src/components/ui/select')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
applyStyle(readStyle())

export function Controls() {
  const [on, setOn] = React.useState(false)
  const [choice, setChoice] = React.useState('a')

  return (
    <section aria-label="Controles" className="mt-8 flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary">Confirmar</Button>
        <Button variant="secondary">Cancelar</Button>
        <Button variant="destructive">Apagar</Button>
        <label className="inline-flex items-center gap-2 text-[13px] text-secondary">
          <Checkbox /> Lembrar
        </label>
        <label className="inline-flex items-center gap-2 text-[13px] text-secondary">
          <Checkbox defaultChecked /> Marcado
        </label>
        <Switch checked={on} onChange={setOn} label="Avisos" />
        <Switch checked onChange={() => undefined} label="Ligado" />
      </div>
      <input
        aria-label="Nome"
        placeholder="Nome do grupo"
        className="h-9 rounded-lg border border-line-control bg-surface-sheet px-3 text-[13px] text-primary placeholder:text-tertiary"
      />
      <AppSelect
        value={choice}
        onValueChange={setChoice}
        ariaLabel="Bot"
        options={[
          { value: 'a', label: 'Bento' },
          { value: 'b', label: 'Lia' },
        ]}
      />
      <ul className="rounded-lg bg-surface-panel p-1 text-[13px]">
        <li className="rounded-md px-3 py-2 text-secondary">Revisar contrato</li>
        <li aria-current="true" className="rounded-md bg-state-selected px-3 py-2 text-primary">
          Ajustar a tela de Projetos
        </li>
        <li className="rounded-md px-3 py-2 text-secondary">Publicar notas</li>
      </ul>
      <p className="text-[13px]">
        <span className="text-status-success">Concluído</span> ·{' '}
        <span className="text-status-attention">Esperando você</span> ·{' '}
        <span className="text-status-danger">Falhou</span> ·{' '}
        <a href="#x" className="text-link underline">
          Ver detalhes
        </a>
      </p>
    </section>
  )
}

const root = document.getElementById('root')

if (root)
  createRoot(root).render(
    <ThemeProvider>
      <main className="min-h-screen bg-appBg p-8 text-primary">
        <div className="mx-auto max-w-[640px] rounded-xl bg-surface-sheet p-8">
          <AppearanceSection />
          <Controls />
        </div>
      </main>
    </ThemeProvider>,
  )

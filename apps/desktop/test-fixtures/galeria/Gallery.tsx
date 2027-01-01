// Copyright Guilherme Vasques Ltda. See NOTICE.
import { useState } from 'react'

import { Button } from '../../src/components/ui/button'
import { AppSelect } from '../../src/components/ui/select'

import { galleryUrl, parseAddress, SCENARIOS } from './address'
import { ApprovalScenario } from './ApprovalScenario'
import { QueueScenario } from './QueueScenario'

import type { GalleryAddress } from './address'

const SCENARIO_OPTIONS = Object.entries(SCENARIOS).map(([value, label]) => ({ value, label }))

export function Gallery({ address }: { address: GalleryAddress }) {
  const [copyStatus, setCopyStatus] = useState<'copied' | 'failed'>()
  const update = (name: keyof GalleryAddress, value: string) => {
    const params = new URLSearchParams(location.search)

    params.set(name, value)
    location.assign(galleryUrl(parseAddress(params.toString())))
  }

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(new URL(galleryUrl(address), location.origin).href)
      setCopyStatus('copied')
    } catch {
      setCopyStatus('failed')
    }
  }

  return (
    <main className="min-h-screen bg-canvas text-main">
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6">
        <header className="space-y-1">
          <h1 className="text-xl font-semibold">Galeria de situações</h1>
          <p className="text-sm text-secondary">Dados fictícios. As ações são simuladas.</p>
        </header>

        <nav aria-label="Opções da prévia" className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1 basis-64 space-y-1">
            <label htmlFor="scenario" className="text-xs text-secondary">
              Cenário
            </label>
            <AppSelect
              id="scenario"
              value={address.scenario}
              options={SCENARIO_OPTIONS}
              onValueChange={(value) => update('scenario', value)}
            />
          </div>
          <div className="w-28 space-y-1">
            <label htmlFor="theme" className="text-xs text-secondary">
              Tema
            </label>
            <AppSelect
              id="theme"
              value={address.theme}
              options={[
                { value: 'light', label: 'Claro' },
                { value: 'dark', label: 'Escuro' },
              ]}
              onValueChange={(value) => update('theme', value)}
            />
          </div>
          <div className="w-28 space-y-1">
            <label htmlFor="width" className="text-xs text-secondary">
              Largura
            </label>
            <AppSelect
              id="width"
              value={String(address.width)}
              options={[
                { value: '360', label: '360 px' },
                { value: '720', label: '720 px' },
              ]}
              onValueChange={(value) => update('width', value)}
            />
          </div>
          <Button variant="secondary" size="md" onClick={() => void copyAddress()}>
            Copiar endereço
          </Button>
          <Button variant="ghost" size="md" onClick={() => location.reload()}>
            Reiniciar cenário
          </Button>
        </nav>
        {copyStatus && (
          <p role="status" className="text-sm text-secondary">
            {copyStatus === 'copied'
              ? 'Endereço copiado.'
              : 'Copie o endereço na barra do navegador.'}
          </p>
        )}

        <div className="overflow-x-auto rounded-xl bg-surface-panel p-4">
          <section
            aria-label={SCENARIOS[address.scenario]}
            data-gallery-preview=""
            className="@container mx-auto rounded-xl bg-surface-sheet p-4"
            style={{ width: address.width }}
          >
            {address.scenario.startsWith('approval-') ? (
              <ApprovalScenario scenario={address.scenario} />
            ) : (
              <QueueScenario scenario={address.scenario} />
            )}
          </section>
        </div>
      </div>
    </main>
  )
}

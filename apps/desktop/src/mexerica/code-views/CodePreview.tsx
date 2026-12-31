import { useMemo } from 'react'

import { FilePreviewFrame } from '../../components/agent/artifacts/FilePreviewFrame'
import { t } from '../../i18n'

import { CellTable } from './CellTable'
import { DataTree } from './DataTree'
import { inertPage } from './inertPage'

import type { CodeView } from './views'
import type { ComponentType } from 'react'

export type MarkdownComponent = ComponentType<{ children: string }>

function Table({ read }: { read: () => string[][] }) {
  const [columns = [], ...rows] = useMemo(() => read(), [read])

  return (
    <CellTable columns={columns} count={rows.length} cell={(row, column) => rows[row]?.[column]} />
  )
}

function Data({ read }: { read: Extract<CodeView, { kind: 'data' }>['read'] }) {
  const node = useMemo(() => read(), [read])

  return node && <DataTree node={node} />
}

function Page({ code }: { code: string }) {
  const html = useMemo(() => inertPage(code, t('Internet image not loaded')), [code])

  return <FilePreviewFrame html={html} title={t('Preview')} className="h-96 w-full rounded" />
}

/** What the code stands for: its data, its table, its page or its text. */
export function CodePreview({
  view,
  code,
  Markdown,
}: {
  view: CodeView
  code: string
  Markdown: MarkdownComponent
}) {
  if (view.kind === 'data') return <Data read={view.read} />
  if (view.kind === 'table') return <Table read={view.read} />

  return view.kind === 'page' ? <Page code={code} /> : <Markdown>{code}</Markdown>
}

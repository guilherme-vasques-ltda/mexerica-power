import { Bot } from 'lucide-react'
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'
import { t } from '../../i18n'
import { setEngineUpdates, useEngineUpdates } from '../engine-updates/use-engine-updates'

import { programName, programRows } from './model'

import type { LocalAgentProvider } from '../../api/local-agent-providers'
import type { EngineUpdatesState } from '../engine-updates/contract'
import type { ProgramRow, ProgramState } from './model'

const ABOUT: Partial<Record<LocalAgentProvider, string>> = {
  'claude-code': t('A program from Anthropic, the company behind Claude.'),
  codex: t('A program from OpenAI, the company behind ChatGPT.'),
  grok: t('A program from xAI, the company behind Grok.'),
  antigravity: t('A program from Google.'),
  opencode: t('An open program that talks to many AI services.'),
  dsh: t('A program from DeepSeek.'),
  hermes: t('A program from Nous Research.'),
  pi: t('An open program called Pi.'),
  cursor: t('A program from Cursor.'),
  codebuddy: t('A program from Tencent.'),
  minimax: t('A program from MiniMax.'),
}

const STATE: Record<ProgramState, { label: string; tone: string }> = {
  'in-use': { label: t('Used by your Bots'), tone: 'text-success' },
  ready: { label: t('Ready to use|program'), tone: 'text-success' },
  'signed-out': { label: t('Needs you to sign in'), tone: 'text-warning' },
  installed: { label: t('Installed'), tone: 'text-secondary' },
}

const day = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function updateText(row: ProgramRow, name: string): string | null {
  if (row.update === 'updating') return t('Updating…')
  if (row.update === 'failed') return t('Could not update {name}', { name })
  if (row.update === 'manual') return t('Updated outside this app')

  return null
}

const showState = (request: Promise<EngineUpdatesState>) =>
  request.then(setEngineUpdates, (err: unknown) =>
    toast.apiError(t('Could not change automatic updates'), err),
  )

/** Looks again now: the engines, and what the runtime reads of each program. */
async function lookAgain(): Promise<void> {
  await Promise.all([
    showState(window.api.mexericaEngineUpdatesScan()),
    api.localRuntimeRefresh().catch(() => {}),
  ])
}

type Props = {
  /** Opens This computer, where a program is added with a sign-in of its own. */
  onOpenThisComputer: () => void
}

/** The AI programs found on this computer, each with its state in plain words. */
export function ProgramsPart({ onOpenThisComputer }: Props) {
  const engines = useEngineUpdates()
  const local = useLocalRuntimeState()
  const rows = programRows(local, engines)
  const [asked, setAsked] = useState(false)
  const [confirm, setConfirm] = useState<ProgramRow | null>(null)
  const looking = engines.scanning || (!asked && !engines.scannedAt)

  useEffect(() => {
    void lookAgain().finally(() => setAsked(true))
  }, [])

  return (
    <div>
      {rows.length === 0 && looking && (
        <p className="py-6 text-center text-[13px] text-tertiary" role="status">
          {t('Looking for AI programs on this computer…')}
        </p>
      )}
      {rows.length === 0 && !looking && (
        <div className="py-6 text-center" role="status">
          <p className="text-[13px] font-medium text-main">
            {t('We found no AI program on this computer.')}
          </p>
          <p className="mt-1 text-[12px] text-tertiary">
            {t(
              'That is fine: your Bots already work without one. If you just installed one, press Look again.',
            )}
          </p>
        </div>
      )}
      <ul className="divide-y divide-line-control/70">
        {rows.map((row) => {
          const name = programName(row.provider)
          const state = STATE[row.state]
          const update = updateText(row, name)

          return (
            <li key={row.provider} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <div className="truncate text-[13px] text-main">
                  {name}
                  {row.version && (
                    <span className="ml-1.5 text-tertiary">
                      {t('version {version}', { version: row.version })}
                    </span>
                  )}
                </div>
                {ABOUT[row.provider] && (
                  <p className="text-[12px] text-tertiary">{ABOUT[row.provider]}</p>
                )}
                <p className="text-[12px]" role="status">
                  <span className={`font-medium ${state.tone}`}>{state.label}</span>
                  {row.state === 'signed-out' && (
                    <span className="text-tertiary">
                      {' · '}
                      {t('Open it and sign in with your account, then press Look again.')}
                    </span>
                  )}
                  {update && <span className="text-tertiary"> · {update}</span>}
                </p>
              </div>
              <div className="flex flex-shrink-0 gap-2">
                {row.update === 'failed' && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      void showState(window.api.mexericaEngineUpdatesRetry(row.provider))
                    }
                  >
                    {t('Try again')}
                  </Button>
                )}
                {row.use && (
                  <Button
                    size="sm"
                    onClick={() => (row.use === 'adopt' ? setConfirm(row) : onOpenThisComputer())}
                  >
                    {t('Use this')}
                  </Button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      <label className="mt-2 flex items-start justify-between gap-3 border-t border-line-control pt-3">
        <div>
          <div className="text-[13px] font-medium text-main">
            {t('Keep these programs up to date by themselves')}
          </div>
          <p className="mt-1 text-[12px] text-tertiary">
            {t(
              'Checks when the app opens and every few hours. It waits while a task is running, so no chat is cut off.',
            )}
          </p>
        </div>
        <Switch
          checked={engines.enabled}
          label={t('Keep these programs up to date by themselves')}
          onChange={(enabled) => void showState(window.api.mexericaEngineUpdatesEnable(enabled))}
        />
      </label>
      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="text-[12px] text-tertiary">
          {engines.scannedAt ? t('Last looked {when}', { when: day(engines.scannedAt) }) : ''}
        </span>
        <Button
          size="sm"
          variant="secondary"
          disabled={engines.scanning}
          onClick={() => void lookAgain()}
        >
          {engines.scanning ? t('Looking…') : t('Look again')}
        </Button>
      </div>
      <AppAlertDialog
        open={confirm !== null}
        title={t('Use {name} in your Bots?', {
          name: confirm ? programName(confirm.provider) : '',
        })}
        description={t(
          'The Bots on this computer can then answer through {name}, using the plan of the account you signed in to it. You keep paying that plan as today, and nothing extra to Mexerica. You can switch back at any time.',
          { name: confirm ? programName(confirm.provider) : '' },
        )}
        confirmLabel={t('Use this')}
        icon={<Bot className="h-4 w-4" strokeWidth={2} />}
        onConfirm={async () => {
          if (confirm) await api.localRuntimeAdopt(confirm.provider)
        }}
        onClose={() => setConfirm(null)}
      />
    </div>
  )
}

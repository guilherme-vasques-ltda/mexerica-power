import { CirclePlus, Lock, X } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'

import type { ProtectedApp } from './bridge.ts'
import type { ReactNode } from 'react'

const PREVIEW = 6

type Note = { text: string; undo?: ProtectedApp }

function Heading({
  icon,
  title,
  children,
}: {
  icon: ReactNode
  title: string
  children?: ReactNode
}) {
  return (
    <div>
      <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-main">
        {icon}
        {title}
      </h3>
      {children && <p className="mt-0.5 text-[12px] text-tertiary">{children}</p>}
    </div>
  )
}

/** The apps that ship protected. Each is a plain line with a padlock: nothing here can be pressed. */
function Mandatory({ apps }: { apps: readonly ProtectedApp[] }) {
  const [all, setAll] = useState(false)
  const shown = all ? apps : apps.slice(0, PREVIEW)

  return (
    <div className="space-y-2 px-4 py-3">
      <Heading icon={<Lock aria-hidden size={14} />} title={sky('Always protected')}>
        {sky('They come with Mexerica and cannot be removed.')}
      </Heading>
      {apps.length === 0 && (
        // Main sends this list. Without it, nothing here may look as if it were protected.
        <p role="alert" className="text-[12px] font-semibold text-status-danger">
          {sky(
            'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.',
          )}
        </p>
      )}
      <ul aria-label={sky('Always protected')} className="grid grid-cols-3 gap-2">
        {shown.map((app) => (
          <li
            key={app.bundleId}
            className="flex items-center gap-2 rounded-lg border border-line-control bg-surface-sunken px-2.5 py-1.5 text-[12px] text-main"
          >
            <span className="min-w-0 flex-1 truncate">{app.name}</span>
            <Lock
              role="img"
              aria-label={sky('Always protected, cannot be removed')}
              size={12}
              className="shrink-0 text-tertiary"
            />
          </li>
        ))}
      </ul>
      {apps.length > PREVIEW && (
        <Button size="xs" variant="ghost" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? sky('Show fewer') : sky('See all {n} apps', { n: apps.length })}
        </Button>
      )}
      <p className="text-[12px] text-tertiary">
        {sky('It also applies to any password field, in any app.')}
      </p>
    </div>
  )
}

/**
 * Where Skyberga never reads, points or acts. The first list ships with Mexerica and is locked;
 * the second is the person's, and it can only add protection, never take one away.
 */
export function ProtectedApps({
  mandatory,
  userApps,
  disabled,
  onPick,
  onChange,
}: {
  mandatory: readonly ProtectedApp[]
  userApps: readonly ProtectedApp[]
  disabled: boolean
  /** Opens the macOS app picker. */
  onPick: () => Promise<ProtectedApp | null>
  onChange: (apps: ProtectedApp[]) => void
}) {
  const [note, setNote] = useState<Note | null>(null)

  async function add() {
    const app = await onPick().catch(() => null)

    if (!app) return
    if (mandatory.some((known) => known.bundleId === app.bundleId))
      setNote({ text: sky('{app} is already always protected.', { app: app.name }) })
    else if (userApps.some((known) => known.bundleId === app.bundleId))
      setNote({ text: sky('{app} is already on your list.', { app: app.name }) })
    else {
      setNote(null)
      onChange([...userApps, app])
    }
  }

  function remove(app: ProtectedApp) {
    onChange(userApps.filter((known) => known.bundleId !== app.bundleId))
    setNote({ text: sky('{app} is no longer protected by you.', { app: app.name }), undo: app })
  }

  function undo(app: ProtectedApp) {
    setNote(null)
    if (!userApps.some((known) => known.bundleId === app.bundleId)) onChange([...userApps, app])
  }

  return (
    <>
      <Mandatory apps={mandatory} />
      <div className="space-y-2 px-4 py-3">
        <Heading icon={<CirclePlus aria-hidden size={14} />} title={sky('Protected by you')} />
        {userApps.length === 0 ? (
          <p className="text-[12px] text-tertiary">{sky('You have not added any app yet.')}</p>
        ) : (
          <ul aria-label={sky('Protected by you')} className="space-y-1.5">
            {userApps.map((app) => (
              <li
                key={app.bundleId}
                className="flex items-center gap-2 rounded-lg border border-line-control bg-surface-sunken py-1 pl-2.5 pr-1 text-[12px] text-main"
              >
                <span className="min-w-0 flex-1 truncate">{app.name}</span>
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={sky('Remove {app}', { app: app.name })}
                  onClick={() => remove(app)}
                  className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-tertiary outline-none hover:bg-state-hover hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <X aria-hidden size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" disabled={disabled} onClick={() => void add()}>
            {sky('Add app')}
          </Button>
          {note && (
            <p role="status" className="flex items-center gap-2 text-[12px] text-secondary">
              {note.text}
              {note.undo && (
                <Button size="xs" variant="ghost" onClick={() => note.undo && undo(note.undo)}>
                  {sky('Undo')}
                </Button>
              )}
            </p>
          )}
        </div>
      </div>
    </>
  )
}

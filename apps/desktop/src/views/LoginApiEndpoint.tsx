// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MoreHorizontal, Server } from 'lucide-react'

import { Button } from '../components/ui/button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../components/ui/menu'
import { t } from '../i18n'

import { EXAMPLE_API_URL } from './useLoginServer'

import type { LoginServerState } from './useLoginServer'

/** Discrete top-right menu keeping self-hosted server settings out of the main sign-in flow. */
export function LoginServerMenu({ server }: { server: LoginServerState }) {
  if (!server.current) return null

  return (
    <Menu>
      <MenuTrigger
        aria-label={t('Server options')}
        className="titlebar-no-drag flex size-8 items-center justify-center rounded-md text-tertiary transition-colors hover:bg-state-hover hover:text-primary"
      >
        <MoreHorizontal className="size-4" strokeWidth={1.8} />
      </MenuTrigger>
      <MenuContent align="end" className="min-w-52">
        <MenuItem icon={<Server className="size-3.5" />} onClick={server.openEditor}>
          {t('Self-hosted? Set API endpoint')}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

/** Shown inline only when a custom server is active or being edited. */
export function LoginApiEndpoint({
  server,
  inputClassName,
}: {
  server: LoginServerState
  inputClassName: string
}) {
  if (!server.current) return null

  if (!server.editing) {
    if (!server.custom) return null

    return (
      <button
        type="button"
        onClick={server.openEditor}
        className="mt-5 text-[12px] text-tertiary hover:text-secondary titlebar-no-drag"
      >
        {t('Server: {host} · Change', { host: new URL(server.current).host })}
      </button>
    )
  }

  return (
    <form
      className="mt-5 w-full flex flex-col gap-2 rounded-xl border border-line-control bg-surface-raised p-3"
      onSubmit={(e) => {
        e.preventDefault()
        void server.save(server.value)
      }}
    >
      <input
        type="url"
        value={server.value}
        onChange={(e) => server.setValue(e.target.value)}
        placeholder={EXAMPLE_API_URL}
        autoFocus
        className={inputClassName}
      />
      <div className="flex items-center gap-2">
        <Button
          type="submit"
          size="sm"
          disabled={!server.value.trim()}
          className="titlebar-no-drag"
        >
          {t('Save')}
        </Button>
        {server.custom && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void server.save(null)}
            className="titlebar-no-drag"
          >
            {t('Use Nuphos Cloud')}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={server.closeEditor}
          className="ml-auto titlebar-no-drag"
        >
          {t('Cancel')}
        </Button>
      </div>
    </form>
  )
}

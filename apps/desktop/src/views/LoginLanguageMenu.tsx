// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Check, ChevronDown, Globe } from 'lucide-react'

import { Menu, MenuContent, MenuItem, MenuTrigger } from '../components/ui/menu'
import { LOCALES, locale, setLocale, t } from '../i18n'

import type { Locale } from '../i18n'

const FEATURED_CODES: readonly Locale[] = ['pt-BR', 'en', 'es']

const SHORT_LABEL: Partial<Record<Locale, string>> = {
  'pt-BR': 'Português (BR)',
  en: 'English',
  es: 'Español',
}

function quickLocales(): readonly (typeof LOCALES)[number][] {
  const featured = FEATURED_CODES.flatMap((code) => {
    const match = LOCALES.find((item) => item.code === code)

    return match ? [match] : []
  })

  if (featured.some((item) => item.code === locale)) return featured
  const active = LOCALES.find((item) => item.code === locale)

  return active ? [active, ...featured.slice(0, 2)] : featured
}

/**
 * Prominent language picker at the top of the sign-in screen: quick switches for the main
 * languages plus a menu with every supported locale.
 */
export function LoginLanguageMenu() {
  const quick = quickLocales()
  const extraCount = LOCALES.length - quick.length

  return (
    <div
      role="group"
      aria-label={t('Language')}
      className="titlebar-no-drag flex flex-wrap items-center gap-1 rounded-lg border border-line-control bg-surface-raised p-0.5"
    >
      <Globe
        className="ml-1.5 mr-0.5 size-3.5 shrink-0 text-tertiary"
        strokeWidth={1.8}
        aria-hidden
      />
      {quick.map((option) => {
        const active = option.code === locale

        return (
          <button
            key={option.code}
            type="button"
            lang={option.code}
            aria-pressed={active}
            onClick={() => {
              if (!active) setLocale(option.code)
            }}
            className={clsx(
              'rounded-md px-2 py-1 text-[12px] font-medium transition-colors',
              active
                ? 'bg-state-selected text-primary'
                : 'text-secondary hover:bg-state-hover hover:text-primary',
            )}
          >
            {SHORT_LABEL[option.code] ?? option.name}
          </button>
        )
      })}
      <Menu>
        <MenuTrigger
          aria-label={t('More languages')}
          className="flex items-center gap-0.5 rounded-md px-2 py-1 text-[12px] font-medium text-secondary transition-colors hover:bg-state-hover hover:text-primary"
        >
          <span>+{extraCount}</span>
          <ChevronDown className="size-3" strokeWidth={2} aria-hidden />
        </MenuTrigger>
        <MenuContent align="end" className="min-w-48">
          {LOCALES.map((option) => (
            <MenuItem
              key={option.code}
              lang={option.code}
              hint={option.code === locale ? <Check className="size-3.5" /> : undefined}
              onClick={() => {
                if (option.code !== locale) setLocale(option.code)
              }}
            >
              {option.name}
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
    </div>
  )
}

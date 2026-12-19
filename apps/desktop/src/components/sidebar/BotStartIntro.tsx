// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Download, LayoutTemplate, Link2, Plus } from 'lucide-react'
import { useEffect, useRef } from 'react'

import { t } from '../../i18n'
import { MexeriquinhaImage } from '../../mexerica/MexeriquinhaImage'
import { mexeriquinhaArt } from '../../mexerica/mexeriquinhas'

import type { LucideIcon } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'

type StartChoice = { icon: LucideIcon; title: string; detail: string; onClick: () => void }

export function BotStartIntro({
  onCreate,
  onTemplate,
  onImport,
  onExternal,
  guide,
  visible = true,
  firstBot = false,
}: {
  visible?: boolean
  firstBot?: boolean
  /** The way to a first Bot while a step before it is open: it shows above the choices. */
  guide?: ReactNode
  onCreate: () => void
  onTemplate: () => void
  onImport: () => void
  /** Set only when external Bots can be connected here. */
  onExternal?: () => void
}) {
  const intro = useRef<HTMLElement>(null)

  // Texts reveal: its lines rise in turn once shown, from a frame after mount so they animate.
  useEffect(() => {
    const el = intro.current

    if (!el) return
    if (!visible) {
      el.classList.remove('is-shown')

      return
    }
    el.getBoundingClientRect()
    const frame = requestAnimationFrame(() => el.classList.add('is-shown'))

    return () => cancelAnimationFrame(frame)
  }, [visible])

  const choices: StartChoice[] = [
    {
      icon: Plus,
      title: t('Create from scratch'),
      detail: t('Pick a name and a face. You set up the rest.'),
      onClick: onCreate,
    },
    {
      icon: LayoutTemplate,
      title: t('Start from a template'),
      detail: t('Begin with a ready-made role and instructions.'),
      onClick: onTemplate,
    },
    {
      icon: Download,
      title: t('Import from Grok Bot'),
      detail: t('Bring a Bot you already have in Grok Bot, with its skills and memories.'),
      onClick: onImport,
    },
  ]

  if (onExternal)
    choices.push({
      icon: Link2,
      title: t('Connect external Bot'),
      detail: t('Talk to your Grok Bot from here. It keeps its tools and account in Grok.'),
      onClick: onExternal,
    })

  return (
    <section
      ref={intro}
      className="t-stagger t-bot-start mx-auto flex w-full max-w-[640px] flex-col items-center pb-1 text-center @container"
    >
      <Line index={0}>
        <div aria-hidden className="flex items-end justify-center gap-2">
          {/* Three Mexeriquinhas a new Bot may get, standing on one line; the middle one is a little taller. */}
          <MexeriquinhaImage
            art={mexeriquinhaArt('', 'gentileza')}
            state="livre"
            animate={visible}
            size={64}
            className="size-16 object-contain"
          />
          <MexeriquinhaImage
            art={mexeriquinhaArt('', 'codaba')}
            state="livre"
            animate={visible}
            size={80}
            className="size-20 object-contain"
          />
          <MexeriquinhaImage
            art={mexeriquinhaArt('', 'pincelima')}
            state="livre"
            animate={visible}
            size={64}
            className="size-16 object-contain"
          />
        </div>
      </Line>
      <Line index={1}>
        <h1 className="mt-6 text-[22px] font-semibold tracking-tight text-primary">
          {firstBot ? t('Start with your first Bot') : t('Create a Bot|title')}
        </h1>
      </Line>
      <Line index={2}>
        <p className="mx-auto mt-2 max-w-[440px] text-[13px] leading-relaxed text-secondary">
          {t(
            'A Bot is an AI teammate with its own name and face. It helps you and your team every day.',
          )}
        </p>
      </Line>
      <Line index={3}>
        {guide && <div className="flex justify-center text-left">{guide}</div>}
        <ul
          aria-label={t('Ways to start')}
          className="mt-8 grid w-full grid-cols-1 gap-3 text-left @lg:grid-cols-2"
        >
          {choices.map((choice, index) => (
            <li
              key={choice.title}
              className={clsx('flex', choices.length % 2 === 1 && index === 0 && '@lg:col-span-2')}
            >
              <ChoiceCard choice={choice} primary={index === 0} />
            </li>
          ))}
        </ul>
      </Line>
    </section>
  )
}

/** One way to start: the whole card is the button, with its name and one line of what it does. */
function ChoiceCard({ choice, primary }: { choice: StartChoice; primary: boolean }) {
  const Icon = choice.icon

  return (
    <button
      type="button"
      onClick={choice.onClick}
      className={clsx(
        'flex w-full cursor-pointer flex-col gap-1 rounded-xl border bg-surface-raised p-4 text-left outline-none',
        'transition-[background-color,border-color] duration-[160ms] ease-out hover:bg-surface-hover motion-reduce:transition-none',
        'focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus',
        primary ? 'border-action-primary' : 'border-line-control',
      )}
    >
      <span className="flex items-center gap-2 text-[14px] font-medium text-primary">
        <Icon aria-hidden className="size-4 shrink-0 text-secondary" strokeWidth={1.8} />
        {choice.title}
      </span>
      <span className="text-[12.5px] leading-snug text-secondary">{choice.detail}</span>
    </button>
  )
}

/** One line of the texts reveal: the preset's line moves; what it holds keeps its own layout. */
function Line({ index, children }: { index: number; children: ReactNode }) {
  return (
    <div className="t-stagger-line w-full" style={{ '--line': index } as CSSProperties}>
      {children}
    </div>
  )
}

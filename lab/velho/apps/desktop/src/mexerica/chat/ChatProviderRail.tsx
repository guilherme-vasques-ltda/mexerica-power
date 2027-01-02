// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Boxes, Citrus, Shapes } from 'lucide-react'

import {
  ClaudeIcon,
  CodexIcon,
  DeepSeekIcon,
  GrokIcon,
  OpenCodeIcon,
} from '../../components/agent/panel/icons'
import { GoogleIcon } from '../../components/BrandIcons'
import { Button } from '../../components/ui/button'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'
import { providerMarkFor } from '../connect-ai/logos/marks'
import { ProviderMark as CardMark } from '../connect-ai/logos/ProviderLogo'

const marks = new Map([
  ['anthropic', <ClaudeIcon className="size-4" />],
  ['deepseek', <DeepSeekIcon className="size-4" />],
  ['google', <GoogleIcon className="size-4" />],
  ['ia do mexerica', <Citrus aria-hidden className="size-4" />],
  ['openai', <CodexIcon className="size-4" />],
  ['opencode', <OpenCodeIcon className="size-4" />],
  ['xai', <GrokIcon className="size-4" />],
])

function ProviderMark({ provider }: { provider: string | null }) {
  if (provider === null) return <Boxes aria-hidden className="size-4" />
  if (!provider) return <Shapes aria-hidden className="size-4" />
  const mark = marks.get(provider.toLowerCase())
  const card = providerMarkFor(provider)

  if (mark) return mark
  if (card) return <CardMark id={card} className="size-4" />

  return (
    <span aria-hidden className="text-[11px] font-semibold uppercase">
      {Array.from(provider).slice(0, 2).join('')}
    </span>
  )
}

export function ChatProviderRail({
  providers,
  selected,
  onSelect,
}: {
  providers: readonly string[]
  selected: string | null
  onSelect: (provider: string | null) => void
}) {
  return (
    <div
      role="group"
      aria-label={t('Providers')}
      className="flex w-11 shrink-0 flex-col items-center gap-1 self-start p-1.5"
    >
      {[null, ...providers].map((provider) => {
        const label = provider === null ? t('All providers') : provider || t('Other models')

        return (
          <Tooltip
            key={provider === null ? 'all' : `provider:${provider}`}
            content={label}
            side="right"
          >
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={label}
              aria-pressed={selected === provider}
              className="!size-8 aria-pressed:bg-state-selected aria-pressed:text-main"
              onClick={() => onSelect(provider)}
            >
              <ProviderMark provider={provider} />
            </Button>
          </Tooltip>
        )
      })}
    </div>
  )
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Each card's mark. Where and under which rule each one came from is in ORIGEM.md beside this
// file; a provider without a published rule for its mark shows its initial in a color.

import { Plug } from 'lucide-react'

import { BRAND_SYMBOL } from '../../brandAssets'

import concentrate from './concentrate.svg?url'
import experiential from './experiential.svg?url'
import huggingface from './huggingface.svg?url'
import impossibl from './impossibl.png?url'
import baseten from './lobe/baseten.svg?url'
import cerebras from './lobe/cerebras-color.svg?url'
import deepseek from './lobe/deepseek-color.svg?url'
import fireworks from './lobe/fireworks-color.svg?url'
import ling from './lobe/ling-color.svg?url'
import mistral from './lobe/mistral-color.svg?url'
import moonshot from './lobe/moonshot.svg?url'
import opencode from './lobe/opencode.svg?url'
import qwen from './lobe/qwen-color.svg?url'
import together from './lobe/together-color.svg?url'
import typesafe from './lobe/typesafeai.svg?url'
import xai from './lobe/xai.svg?url'
import verboo from './verboo.png?url'
import vercel from './vercel.svg?url'

import type { CardId } from '../connectAiDraft'
import type { PENDING_PI_PROVIDERS } from '../piCatalog'

export type LogoId = CardId | (typeof PENDING_PI_PROVIDERS)[number][0]

const INITIALS: Partial<Record<LogoId, { letter: string; color: string }>> = {
  maritaca: { letter: 'M', color: '#1f8a4c' },
  glm: { letter: 'G', color: '#2d5bff' },
}

const TILE = 'flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg'
const assets: Partial<Record<LogoId, string>> = {
  'ant-ling': ling,
  baseten,
  cerebras,
  concentrate,
  deepseek,
  'experiential-labs': experiential,
  fireworks,
  huggingface,
  impossibl,
  mistral,
  'moonshotai-cn': moonshot,
  opencode,
  'opencode-go': opencode,
  'qwen-token-plan': qwen,
  'qwen-token-plan-cn': qwen,
  together,
  typesafe,
  verboo,
  'vercel-ai-gateway': vercel,
  xai,
}

const kimi = (id: LogoId) => id === 'kimi' || id === 'kimi-coding' || id === 'moonshotai-cn'

/** OpenRouter's glyph in Grape, as its brand page publishes it. */
function OpenRouterGlyph({ className = 'h-5 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 1024 730" className={className} aria-hidden="true">
      <path
        d="M795.893 0C915.776 0 1012.95 97.9963 1012.95 218.88C1012.95 339.764 915.776 437.76 795.893 437.76L1011.2 654.869C1038.55 682.447 1019.18 729.6 980.504 729.6H361.77C161.97 729.6 0 566.273 0 364.8C0 163.327 161.97 0 361.77 0L795.893 0ZM361.77 145.92C241.89 145.92 144.708 243.916 144.708 364.8C144.708 485.684 241.89 583.68 361.77 583.68C481.649 583.68 578.831 485.684 578.831 364.8C578.831 243.916 481.649 145.92 361.77 145.92Z"
        fill="#7624F4"
      />
    </svg>
  )
}

/** Kimi's "K only" mark for light backgrounds, as its brand guide publishes it. */
function KimiMark({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 25" className={className} aria-hidden="true">
      <path
        d="M21.7202 0.939941C22.9502 0.939941 23.9502 1.93994 23.9502 3.16994C23.9502 4.39994 22.9502 5.39994 21.7202 5.39994H19.7502C19.6002 5.39994 19.4902 5.27994 19.4902 5.13994V3.16994C19.4902 1.93994 20.4902 0.939941 21.7202 0.939941Z"
        fill="#1783FF"
      />
      <path
        d="M9.39 13.9501L17.82 5.59012C17.98 5.43012 17.89 5.12012 17.68 5.12012H13.14C13.14 5.12012 13.04 5.14012 13 5.18012L3.92 14.1901C3.78 14.3301 3.57 14.2101 3.57 13.9801V5.39012C3.57 5.24012 3.47 5.12012 3.35 5.12012H0.219999C0.0999993 5.12012 0 5.24012 0 5.39012V23.9201C0 24.0701 0.0999993 24.1901 0.219999 24.1901H3.35C3.47 24.1901 3.57 24.0701 3.57 23.9201V20.1401C3.57 20.0601 3.6 19.9801 3.65 19.9301L6.47 17.1401C6.54 17.0701 6.63 17.0601 6.71 17.1101L14.24 22.6501C15.47 23.4801 16.85 23.9901 18.25 24.1401C18.37 24.1501 18.48 24.0301 18.48 23.8701V20.3101C18.48 20.1701 18.4 20.0601 18.29 20.0501C17.47 19.9201 16.66 19.6001 15.94 19.1101L9.42 14.3901C9.28 14.3001 9.27 14.0701 9.39 13.9501Z"
        fill="black"
      />
    </svg>
  )
}

export function ProviderLogo({ id, name }: { id: LogoId; name?: string }) {
  const initial = INITIALS[id]
  const asset = assets[id]

  if (initial)
    return (
      <span
        aria-hidden="true"
        className={`${TILE} text-[15px] font-semibold text-white`}
        style={{ backgroundColor: initial.color }}
      >
        {initial.letter}
      </span>
    )
  if (id === 'openrouter' || kimi(id) || asset)
    return (
      <span aria-hidden="true" className={`${TILE} border border-line-control bg-white`}>
        {asset ? (
          <img src={asset} alt="" className="h-5 w-5 object-contain" />
        ) : id === 'openrouter' ? (
          <OpenRouterGlyph />
        ) : (
          <KimiMark />
        )}
      </span>
    )
  if (id === 'mexerica')
    return (
      <span aria-hidden="true" className={TILE}>
        <img src={BRAND_SYMBOL} alt="" className="h-8 w-8" />
      </span>
    )

  return (
    <span aria-hidden="true" className={`${TILE} bg-state-selected text-secondary`}>
      {id === 'other' ? (
        <Plug className="h-4 w-4" />
      ) : (
        <span className="font-semibold">{(name ?? id).slice(0, 1).toUpperCase()}</span>
      )}
    </span>
  )
}

/** The card's mark at the size of a runtime icon, where an OpenCode added for a card is shown. */
export function ProviderMark({ id, className }: { id: LogoId; className?: string }) {
  const initial = INITIALS[id]
  const asset = assets[id]

  if (initial)
    return (
      <span
        aria-hidden="true"
        className={`${className ?? ''} inline-flex shrink-0 items-center justify-center rounded-[3px] text-[9px] leading-none font-bold text-white`}
        style={{ backgroundColor: initial.color }}
      >
        {initial.letter}
      </span>
    )
  if (id === 'openrouter') return <OpenRouterGlyph className={className} />
  if (kimi(id)) return <KimiMark className={className} />
  if (asset)
    return (
      <img
        src={asset}
        alt=""
        className={`${className ?? ''} rounded-[3px] bg-white object-contain p-px`}
      />
    )

  return <Plug aria-hidden="true" className={className} />
}

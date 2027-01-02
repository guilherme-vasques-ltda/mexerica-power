// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Citrus } from 'lucide-react'

import {
  ClaudeIcon,
  CodexIcon,
  DeepSeekIcon,
  GrokIcon,
  OpenCodeIcon,
} from '../../components/agent/panel/icons'
import { GoogleIcon } from '../../components/BrandIcons'
import { providerMarkFor } from '../connect-ai/logos/marks'
import { ProviderMark } from '../connect-ai/logos/ProviderLogo'

import { withoutNumber } from './chatModelOrigin'

import type { CardId } from '../connect-ai/connectAiDraft'

const marks = new Map([
  ['anthropic', <ClaudeIcon className="size-4" />],
  ['deepseek', <DeepSeekIcon className="size-4" />],
  ['google', <GoogleIcon className="size-4" />],
  ['ia do mexerica', <Citrus aria-hidden className="size-4" />],
  ['openai', <CodexIcon className="size-4" />],
  ['opencode', <OpenCodeIcon className="size-4" />],
  ['xai', <GrokIcon className="size-4" />],
])

/** A provider's mark in the model lists, by its card when it is known; undefined when it has none. */
export function providerIcon(provider: string, card?: CardId) {
  const name = withoutNumber(provider).toLowerCase()
  const id = card ?? providerMarkFor(name)

  return marks.get(card ?? name) ?? (id && <ProviderMark id={id} className="size-4" />)
}

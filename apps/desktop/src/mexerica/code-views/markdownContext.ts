import { createContext } from 'react'

import type { MarkdownComponent } from './CodePreview'

/** The chat's Markdown, given by the message so a block of it can show as text. */
export const MarkdownContext = createContext<MarkdownComponent | null>(null)

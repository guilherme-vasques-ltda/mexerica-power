// Stands in for src/mexerica/skyberga/copy.ts. Skyberga acts on the computer, so none of its
// screens show in the browser; its texts in every language stay out of the page.
import { locale } from '../src/i18n/index.ts'
import { englishText, fillText } from '../src/i18n/languages.ts'

export const skyLanguage = () => locale

export const sky = (key: string, vars?: Record<string, string | number>) =>
  fillText(englishText(key), vars)

export const skyCount = (n: number, one: string, many: string) => sky(n === 1 ? one : many, { n })

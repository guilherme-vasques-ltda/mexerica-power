import { DetectedCode } from './DetectedCode'
import { PREFIX } from './languages'

/** Draws the fences `useCodeFences` adds. */
export const DETECTED_CODE_RENDERER = {
  language:
    'json html xml sql yaml csv tsv bash php c python go rust java typescript css javascript'
      .split(' ')
      .map((name) => PREFIX + name),
  component: DetectedCode,
}

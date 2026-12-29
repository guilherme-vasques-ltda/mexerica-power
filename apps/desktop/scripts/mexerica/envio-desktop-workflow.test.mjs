import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import yaml from 'js-yaml'

import { PUBLICATION_JOB } from './desktop-feed-approval.mjs'

const workflow = yaml.load(
  readFileSync(
    new URL('../../../../.github/workflows/mexerica-envio-desktop.yml', import.meta.url),
    'utf8',
  ),
)
const TOOLS = '${{ github.workspace }}/.ferramentas/apps/desktop'
const WORKFLOW_SHA = '${{ github.workflow_sha }}'
const checkouts = (job) =>
  workflow.jobs[job].steps.filter((step) => step.uses?.startsWith('actions/checkout@'))
const index = (job, name) => {
  const at = workflow.jobs[job].steps.findIndex((step) => step.name === name)

  assert.notEqual(at, -1, `${job} has no step "${name}"`)

  return at
}

test('the Mac jobs build the product commit and run the release tools of the workflow revision', () => {
  const [product, tools, ...rest] = checkouts('mac')

  assert.equal(product.with.ref, '${{ needs.fonte.outputs.sha }}')
  assert.equal(product.with.path, undefined)
  assert.equal(tools.with.ref, WORKFLOW_SHA)
  assert.equal(tools.with.path, '.ferramentas')
  assert.equal(tools.with['persist-credentials'], false)
  assert.deepEqual(rest, [])
  // The tools install from their own tree, so it carries every local package apps/desktop names.
  const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
  const local = Object.values({ ...manifest.dependencies, ...manifest.devDependencies })
    .filter((spec) => /^(file|link):/u.test(spec))
    .map((spec) => spec.replace(/^(file|link):\.\.\/\.\.\//u, ''))

  assert.deepEqual(
    tools.with['sparse-checkout'].trim().split('\n').sort(),
    ['apps/desktop', ...local].sort(),
  )
  for (const step of workflow.jobs.mac.steps) {
    if (!/scripts\/mexerica\//u.test(step.run ?? '')) continue
    assert.equal(step.env?.FERRAMENTAS, TOOLS, `"${step.name}" names FERRAMENTAS`)
    for (const line of step.run.split('\n').filter((l) => /scripts\/mexerica\//u.test(l)))
      assert.match(
        line,
        /(\$FERRAMENTAS|process\.env\.FERRAMENTAS \+ ')\/scripts\/mexerica\//u,
        line,
      )
  }
})

test('the jobs after the build check out only the workflow revision, so no product code runs there', () => {
  for (const job of ['conferir', 'enviar', 'preparar_feeds', 'publicar_feeds']) {
    const [only, ...rest] = checkouts(job)

    assert.equal(only.with.ref, WORKFLOW_SHA, job)
    assert.equal(only.with.path, undefined, job)
    assert.deepEqual(rest, [], job)
  }
})

test('the separate publication pins the artifact and exposes release credentials only in the approved job', () => {
  const { fonte, conferir, preparar_feeds: stage, publicar_feeds: publish } = workflow.jobs
  const source = fonte.steps.find((step) => step.id === 'fonte').run

  assert.match(source, /git rev-list --first-parent "\$WORKFLOW_SHA"/u)
  assert.match(source, /git log --first-parent --format='%P' "\$WORKFLOW_SHA" \| cut -d' ' -f2 -s/u)
  assert.equal(workflow['run-name'], 'Desktop ${{ inputs.commit }}')
  assert.match(source, /"refs\/remotes\/origin\/release\/\$version"/u)
  assert.match(source, /\[ "\$\(git rev-parse "\$release"\)" != "\$COMMIT" \]/u)
  assert.match(source, /Protected feed publication is not configured/u)
  assert.match(source, /The legacy channel stops at the Desktop bridge/u)
  assert.match(source, /\.can_admins_bypass == false/u)
  assert.match(source, /\.prevent_self_review == true/u)
  assert.match(source, /\.branch_policies\[0\]\.name == "main"/u)
  assert.doesNotMatch(source, /rules\/branches|require_code_owner_review/u)
  assert.match(source, /\$GITHUB_RUN_ATTEMPT/u)
  assert.equal(workflow.on.workflow_dispatch.inputs.promover_feeds.default, false)
  assert.equal(workflow.on.workflow_dispatch.inputs.base_aprovada.required, false)
  assert.equal(typeof workflow.on.pull_request, 'undefined')
  assert.equal(publish.environment, 'desktop-feed-release')
  // The approval history finds the last release by this job's name.
  assert.equal(publish.name, PUBLICATION_JOB)
  assert.deepEqual(publish.needs, ['fonte', 'conferir', 'preparar_feeds'])
  assert.deepEqual(stage.needs, ['fonte', 'conferir'])
  assert.equal(stage.environment, 'desktop-feed-staging')
  assert.match(stage.if, /github\.ref == 'refs\/heads\/main'/u)
  assert.match(stage.steps.at(-1).run, /desktop-feed-actions\.mjs stage/u)
  assert.deepEqual(publish.permissions, { actions: 'read', contents: 'read' })
  assert.match(publish.if, /github\.ref == 'refs\/heads\/main'/u)
  assert.match(publish.if, /!inputs\.enviar && !inputs\.ensaiar_feeds/u)
  assert.equal(conferir.steps.find((step) => step.id === 'receipt').if, 'inputs.promover_feeds')
  const [, , download, promote] = publish.steps

  assert.equal(publish.steps.length, 4)
  assert.equal(download.with['artifact-ids'], '${{ needs.conferir.outputs.artifact }}')
  assert.equal(download.with['run-id'], '${{ github.run_id }}')
  assert.equal(download.with['digest-mismatch'], 'error')
  assert.equal(promote.env.APPROVED_DIGEST, '${{ needs.conferir.outputs.receipt_digest }}')
  assert.equal(promote.env.APPROVED_RECEIPT, '${{ needs.conferir.outputs.receipt }}')
  assert.equal(promote.env.SIGNED_POLICY, '${{ inputs.politica }}')
  assert.equal(promote.env.APPROVED_BASELINE, '${{ inputs.base_aprovada }}')
  assert.equal(
    promote.env.APPROVED_RECEIPT_ATTEMPT,
    '${{ needs.conferir.outputs.receipt_attempt }}',
  )
  assert.equal(
    stage.steps.at(-1).env.APPROVED_RECEIPT_ATTEMPT,
    promote.env.APPROVED_RECEIPT_ATTEMPT,
  )
  assert.equal(conferir.outputs.receipt_attempt, '${{ steps.receipt.outputs.attempt }}')
  assert.match(promote.run, /desktop-feed-actions\.mjs publish/u)
  for (const [name, job] of Object.entries(workflow.jobs)) {
    if (name === 'publicar_feeds') continue
    if (name === 'preparar_feeds') {
      assert.doesNotMatch(
        JSON.stringify(job),
        /secrets\.(?:DESKTOP_RELEASE_|DESKTOP_FEED_ANNOUNCEMENT_)/u,
      )
      assert.match(JSON.stringify(job), /secrets\.DESKTOP_FEED_FILES_/u)
      continue
    }
    assert.doesNotMatch(JSON.stringify(job), /secrets\.(?:DESKTOP_RELEASE_|DESKTOP_FEED_)/u)
  }
})

test('rollback is a distinct approved main workflow with no feed signing credential', () => {
  const rollback = yaml.load(
    readFileSync(
      new URL('../../../../.github/workflows/mexerica-voltar-feed-desktop.yml', import.meta.url),
      'utf8',
    ),
  )

  assert.equal(typeof rollback.on.pull_request, 'undefined')
  assert.equal(rollback.jobs.restaurar.environment, 'desktop-feed-release')
  assert.equal(rollback.jobs.restaurar.needs, 'revisar')
  assert.match(rollback.jobs.restaurar.if, /github\.ref == 'refs\/heads\/main'/u)
  assert.equal(rollback.concurrency.group, workflow.concurrency.group)
  assert.doesNotMatch(
    JSON.stringify(rollback),
    /secrets\.(?:DESKTOP_RELEASE_|DESKTOP_FEED_FILES_)/u,
  )
})

test('each DMG is notarized while the key is there, and checked before its feed and hashes are kept', () => {
  const order = [
    'Restore the notarization key',
    'Sign and notarize',
    'Check the release tools',
    'Notarize and staple the DMG',
    'Remove the notarization key',
    'Check signatures, notarization and rtc-host',
    'Keep the feed of this arch',
  ].map((name) => index('mac', name))

  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  )
  assert.equal(workflow.jobs.mac.steps[index('mac', 'Remove the notarization key')].if, 'always()')
  assert.match(
    workflow.jobs.mac.steps[index('mac', 'Sign and notarize')].run,
    /--config\.dmg\.sign=true/u,
  )
  assert.equal(workflow.jobs.mac.environment, 'desktop-assinatura')
  assert.equal(workflow.jobs.enviar.environment, 'desktop-stable')
  assert.deepEqual(workflow.jobs.conferir.needs, ['fonte', 'mac', 'windows', 'linux'])
})

test('a build takes an openab from another run only when the signature check passed it on', () => {
  const { openab } = workflow.jobs

  assert.equal(openab.environment, undefined)
  assert.deepEqual(openab.permissions, { contents: 'read', actions: 'read', attestations: 'read' })
  assert.doesNotMatch(JSON.stringify(openab), /secrets\./u)
  assert.equal(checkouts('openab')[0].with.ref, WORKFLOW_SHA)
  // `conferir` gathers every artifact named desktop-* into the release folder.
  assert.match(
    openab.steps[index('openab', 'Check where each openab came from')].run,
    /artifact=openab-/u,
  )

  for (const [job, hash] of [
    ['mac', "fromJSON(needs.openab.outputs.hashes)[format('darwin-{0}', matrix.arch)]"],
    ['windows', "fromJSON(needs.openab.outputs.hashes)['win32-x64']"],
    ['linux', "fromJSON(needs.openab.outputs.hashes)['linux-x64']"],
  ]) {
    const { needs, steps } = workflow.jobs[job]
    const downloads = steps.filter((step) => step.uses?.startsWith('actions/download-artifact@'))
    const stage = steps[index(job, 'Stage local runtime')]

    assert.deepEqual(needs, ['fonte', 'openab'], job)
    assert.equal(downloads.length, 1, job)
    assert.equal(downloads[0].if, hash, job)
    assert.equal(downloads[0].with.name, '${{ needs.openab.outputs.artifact }}', job)
    assert.equal(stage.env.OPENAB_SHA256, `\${{ ${hash} }}`, job)
    assert.ok(stage.run.indexOf('--check') < stage.run.indexOf('--openab'), job)
  }
})

test('neither the release nor the workflow that signs openab touches an Actions cache', () => {
  for (const name of ['mexerica-envio-desktop', 'mexerica-openab']) {
    const text = readFileSync(
      new URL(`../../../../.github/workflows/${name}.yml`, import.meta.url),
      'utf8',
    )

    assert.doesNotMatch(text, /uses: (?:actions\/cache|Swatinem\/rust-cache|\.\/)/u, name)
    assert.doesNotMatch(text, /^ +cache(?!: false$)[\w-]*: /mu, name)
  }
})

test('the job that compiles openab cannot sign, and the one that signs runs no code of ours', () => {
  const { compilar, assinar } = yaml.load(
    readFileSync(
      new URL('../../../../.github/workflows/mexerica-openab.yml', import.meta.url),
      'utf8',
    ),
  ).jobs

  assert.deepEqual(compilar.permissions, { contents: 'read' })
  assert.match(compilar.if, /github\.ref == 'refs\/heads\/main'/u)
  assert.ok(assinar.steps.every((step) => step.uses && !step.uses.startsWith('actions/checkout@')))
  assert.deepEqual(
    compilar.strategy.matrix.include.map(({ target, runner }) => [target, runner]),
    [
      ['darwin-arm64', workflow.jobs.mac['runs-on']],
      ['darwin-x64', workflow.jobs.mac['runs-on']],
      ['win32-x64', workflow.jobs.windows['runs-on']],
      ['linux-x64', workflow.jobs.linux['runs-on']],
    ],
  )
})

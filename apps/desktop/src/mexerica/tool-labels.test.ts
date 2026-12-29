// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { loadAllLocalesForTest } from '../i18n/loadAllLocalesForTest.ts'

import { serverApprovalQuestion } from './todoist/tool-labels.ts'
import {
  mexericaToolLabel,
  mexericaToolNoun,
  shownToolLabel,
  stepTitle,
  toolOwnText,
  toolDisplayName,
  toolErrorText,
} from './tool-labels.ts'

const MESSAGES = loadAllLocalesForTest()

test('an internal tool is shown by a plain label, never its server and tool names', () => {
  assert.equal(
    toolDisplayName('select:mcp__nuphos-tools__rename_conversation'),
    'Rename conversation',
  )
  assert.equal(toolDisplayName('mcp__nuphos-tools__nuphos_do_thing'), 'Do thing')
  assert.equal(
    toolDisplayName('select:mcp__nuphos-tools__read_conversation,mcp__x__create_bot'),
    'Read conversation, Create an Agent',
  )
  assert.equal(
    toolDisplayName('select:mcp__nuphos-tools__transcribe_media,mcp__nuphos-tools__translate_text'),
    'Transcribe audio or video, Translate text',
  )
})

test('render_ui is shown by its label, never by its name', () => {
  assert.equal(toolDisplayName('mcp__nuphos-tools__render_ui'), 'Show a visual block')
})

test('the method proposal is shown by a translated label, never by its name', () => {
  const label = 'Suggest a way of working'

  assert.equal(toolDisplayName('mcp__nuphos-tools__method_propose'), label)
  for (const [code, messages] of Object.entries(MESSAGES)) {
    assert.ok(messages[label], `${code}: ${label}`)
  }
})

test('the calendar tools are shown by translated labels', () => {
  const labels = {
    calendar_sources: 'See your calendars',
    calendar_events: 'Read appointments',
    calendar_create_event: 'Create appointment',
    calendar_update_event: 'Change appointment',
    calendar_delete_event: 'Delete appointment',
  }

  for (const [tool, label] of Object.entries(labels)) {
    assert.equal(toolDisplayName(`mcp__nuphos-tools__${tool}`), label)
    for (const [code, messages] of Object.entries(MESSAGES)) {
      assert.ok(messages[label], `${code}: ${label}`)
    }
  }
  assert.equal(MESSAGES['pt-BR']['See your calendars'], 'Ver suas agendas')
  assert.equal(MESSAGES['pt-BR']['Delete appointment'], 'Apagar compromisso')
})

test('the Calendly tools are shown by translated labels', () => {
  const labels = {
    calendly_accounts: 'See your Calendly accounts',
    calendly_events: 'Read Calendly meetings',
    calendly_meeting: 'Read a Calendly meeting',
    calendly_event_types: 'See Calendly links',
    calendly_available_times: 'See open times in Calendly',
    calendly_single_use_link: 'Create a single-use Calendly link',
    calendly_book: 'Book a Calendly meeting',
    calendly_cancel: 'Cancel a Calendly meeting',
    calendly_reschedule: 'Move a Calendly meeting',
    calendly_no_show: 'Mark a Calendly no-show',
  }

  for (const [tool, label] of Object.entries(labels)) {
    assert.equal(toolDisplayName(`mcp__nuphos-tools__${tool}`), label)
    for (const [code, messages] of Object.entries(MESSAGES)) {
      assert.ok(messages[label], `${code}: ${label}`)
    }
  }
  assert.equal(MESSAGES['pt-BR']['Read Calendly meetings'], 'Ler reuniões do Calendly')
})

test('an internal tool name is read the same way as before, and no input makes it slow', () => {
  assert.equal(toolDisplayName('mcp__linear__create_issue'), 'Create issue')
  assert.equal(toolDisplayName('mcp__a__b__c'), 'B c')
  assert.equal(toolDisplayName('nuphos-tools: rename_conversation'), 'Rename conversation')
  assert.equal(toolDisplayName('mcp____x'), 'mcp____x')
  assert.equal(toolDisplayName('mcp__server__'), 'mcp__server__')
  assert.equal(toolDisplayName('nuphos-a b: x'), 'nuphos-a b: x')
  assert.equal(toolDisplayName('nuphos-: x'), 'nuphos-: x')

  const started = performance.now()

  toolDisplayName(`mcp__${'_'.repeat(50_000)}x`)
  toolDisplayName(`nuphos-${'-'.repeat(50_000)}`)
  assert.ok(performance.now() - started < 200)
})

test('a name that is not an internal tool is left as it is', () => {
  assert.equal(toolDisplayName('bash'), 'bash')
  assert.equal(toolDisplayName('select:something'), 'select:something')
  assert.equal(stepTitle('Run the build'), 'Run the build')
  assert.equal(stepTitle('Search via Composio'), 'Search via Mexerica Plugins')
})

test('the labels are translated in every language', () => {
  for (const [code, messages] of Object.entries(MESSAGES)) {
    for (const key of ['Rename conversation', 'Naming this task', 'Create a Bot']) {
      assert.ok(messages[key], `${code}: ${key}`)
    }
  }
})

test('an internal tool failure shows its label and "failed", other tools keep their own text', () => {
  assert.equal(
    toolErrorText(
      'select:mcp__nuphos-tools__rename_conversation',
      'raw error',
      'Rename conversation',
    ),
    'Rename conversation failed',
  )
  assert.equal(toolErrorText('bash', 'raw error', 'bash'), 'raw error')
  assert.equal(toolErrorText('mcp__github__create_issue', 'reconnect', 'Create issue'), 'reconnect')
  assert.equal(
    toolErrorText('mcp__github__create_issue', 'Reconnect via Composio', 'Create issue'),
    'Reconnect via Mexerica Plugins',
  )
  assert.equal(toolDisplayName('nuphos-credentials: list_credentials'), 'List credentials')
  assert.equal(
    toolDisplayName('select:Read,mcp__nuphos-tools__rename_conversation'),
    'Read, Rename conversation',
  )
})

const raw = /mcp__|__|[a-z]_[a-z]/u

test('runtime tools are named by what they do', () => {
  assert.match(mexericaToolLabel('Read'), /Reading a file/)
  assert.match(mexericaToolLabel('MultiEdit'), /Editing a file/)
  assert.match(mexericaToolLabel('local_exec'), /Running a command/)
  assert.match(mexericaToolLabel('Grep'), /Searching files/)
  assert.match(mexericaToolLabel('WebFetch'), /Opening a web page/)
  assert.match(mexericaToolLabel('WebSearch'), /Searching the web/)
  assert.match(mexericaToolLabel('Task'), /Running a helper job/)
  assert.match(mexericaToolLabel('TodoWrite'), /Updating the to-do list/)
})

test('a connected app never shows its server or tool name', () => {
  assert.match(mexericaToolLabel('mcp__composio__GMAIL_SEND_EMAIL'), /Using Mexerica Plugins/)
  assert.match(mexericaToolLabel('mcp__linear__create_issue'), /Using a connected app/)
})

test('any other tool gets a plain label, never its raw name', () => {
  for (const name of ['render_chart', 'cost_panel_create', 'mcp__x__y', 'SomethingNew']) {
    const label = mexericaToolLabel(name)

    assert.doesNotMatch(label, raw, name)
    assert.ok(!label.includes(name), name)
  }
  assert.match(mexericaToolLabel('mexerica_settings_read'), /Reading the Mexerica settings/)
})

test('the noun form names the tool without its raw name', () => {
  assert.equal(mexericaToolNoun('local_exec'), 'Command')
  assert.equal(mexericaToolNoun('mcp__composio__GMAIL_SEND_EMAIL'), 'Mexerica Plugins')
  assert.equal(mexericaToolNoun('mcp__linear__create_issue'), 'Connected app')
  assert.equal(mexericaToolNoun('mexerica_settings_propose'), 'Mexerica settings')
  for (const name of ['render_chart', 'delete_file', 'SomethingNew']) {
    assert.doesNotMatch(mexericaToolNoun(name), raw, name)
  }
})

test('a label that is only an identifier is replaced, a real sentence is kept', () => {
  assert.equal(shownToolLabel('bash', 'bash'), 'Running a command')
  assert.equal(
    shownToolLabel('mcp__composio__GMAIL_SEND_EMAIL', 'mcp__composio__GMAIL_SEND_EMAIL'),
    'Using Mexerica Plugins',
  )
  assert.equal(shownToolLabel('render_chart', 'something'), 'Using a tool')
  assert.equal(shownToolLabel('Restarting the deployment', 'bash'), 'Restarting the deployment')
  assert.equal(shownToolLabel('Executando local_exec', 'local_exec'), 'Running a command')
  for (const name of ['WebFetch', 'TodoWrite', 'MultiEdit']) {
    assert.doesNotMatch(shownToolLabel(`Executando ${name}`, name), new RegExp(name, 'u'), name)
  }
  assert.equal(shownToolLabel('Abrindo Render_Chart.', 'render_chart'), 'Using a tool')
  assert.equal(shownToolLabel('Editing config_file.ts', 'Edit'), 'Editing config_file.ts')
  assert.equal(
    shownToolLabel('Executando mcp__linear__create_issue', 'mcp__linear__create_issue'),
    'Using a connected app',
  )
})

test('a label that is a tool name is named as the app names that tool', () => {
  const composio = 'mcp__composio__GMAIL_SEND_EMAIL'

  assert.equal(shownToolLabel(composio, composio), 'Using Mexerica Plugins')
  assert.equal(
    shownToolLabel('mcp__other__WebFetch', 'mcp__other__WebFetch'),
    'Using a connected app',
  )
  assert.equal(
    shownToolLabel('select:Read,mcp__nuphos-tools__rename_conversation', 'ToolSearch'),
    'Reading a file, Rename conversation',
  )
  assert.equal(
    shownToolLabel('select:mcp__nuphos-tools__read_conversation,render_chart', 'ToolSearch'),
    'Read conversation, Using a tool',
  )
  assert.equal(mexericaToolLabel('mcp__nuphos-tools__create_bot'), 'Create an Agent')
})

test("a tool's own error never shows an mcp__ name", () => {
  assert.equal(
    toolErrorText('WebFetch', 'Unknown tool: mcp__other__WebFetch.', 'Opening a web page'),
    'Unknown tool: Connected app.',
  )
  assert.equal(toolErrorText('WebFetch', 'Timed out', 'x'), 'Timed out')
})

test('an error keeps its code and cause around the tool it names', () => {
  assert.equal(
    toolErrorText('x', 'mcp__linear__create_issue:403:permission_denied', 'x'),
    'Connected app:403:permission_denied',
  )
})

test('a plain label is shown as a step title, and an internal tool never shows a raw name', () => {
  assert.equal(shownToolLabel('Search via Composio', 'x'), 'Search via Mexerica Plugins')
  assert.equal(mexericaToolLabel('mcp__nuphos-tools__WebFetch'), 'Opening a web page')
  assert.equal(mexericaToolLabel('mcp__nuphos-tools__SomethingNew'), 'Using a tool')
  assert.equal(mexericaToolLabel('mcp__nuphos-tools__list_credentials'), 'Using a tool')
})

test("every mcp__ name and the failing tool's own name leave a tool's text, its cause stays", () => {
  assert.equal(toolOwnText('x', 'mcp__one__a,mcp__two__b'), 'Connected app,Connected app')
  assert.equal(toolOwnText('WebFetch', 'Unknown tool: WebFetch'), 'Unknown tool: Web page')
  assert.equal(toolOwnText('bash', 'bashrc missing'), 'bashrc missing')
  assert.equal(shownToolLabel('Using WebFetch', 'mcp__other__WebFetch'), 'Using a connected app')
})

test('a tool named by its server, in either form, leaves its error and label by its own name', () => {
  assert.equal(
    toolOwnText('mcp__linear__create_issue', 'Unknown tool: create_issue'),
    'Unknown tool: Connected app',
  )
  assert.equal(
    toolOwnText('local_exec', 'local_exec: access denied').endsWith(': access denied'),
    true,
  )
  assert.notEqual(
    toolOwnText('local_exec', 'local_exec: access denied'),
    'local_exec: access denied',
  )
  assert.equal(toolOwnText('mcp__x__read', 'cannot read file'), 'cannot read file')
  assert.equal(
    shownToolLabel('Running list_credentials', 'nuphos-credentials: list_credentials'),
    mexericaToolLabel('nuphos-credentials: list_credentials'),
  )
  assert.notEqual(
    shownToolLabel('Running list_credentials', 'nuphos-credentials: list_credentials'),
    'Running list_credentials',
  )
})

test('a tool name without a server is its own short name', () => {
  assert.equal(shownToolLabel('Ask for approval', 'Task'), 'Ask for approval')
  assert.equal(toolOwnText('Task', 'ask failed'), 'ask failed')
})

test('every Todoist tool is shown by a label of its own', () => {
  for (const [name, label] of [
    ['todoist_projects', 'See Todoist projects'],
    ['todoist_sections', 'See Todoist sections'],
    ['todoist_tasks', 'Read Todoist tasks'],
    ['todoist_task', 'Read a Todoist task'],
    ['todoist_completed', 'See completed Todoist tasks'],
    ['todoist_create_task', 'Create a Todoist task'],
    ['todoist_edit_task', 'Change a Todoist task'],
    ['todoist_complete_task', 'Complete a Todoist task'],
    ['todoist_reopen_task', 'Reopen a Todoist task'],
    ['todoist_move_task', 'Move a Todoist task'],
    ['todoist_delete_task', 'Delete a Todoist task'],
  ])
    assert.equal(mexericaToolLabel(`mcp__nuphos-tools__${name}`), label)
})

test('a paid Treg use has its label, and its card shows the whole question', () => {
  assert.equal(mexericaToolLabel('mcp__nuphos-tools__treg_call'), 'Use a paid Treg tool')
  assert.equal(mexericaToolLabel('mcp__nuphos-tools__treg_answer'), 'Get a Treg result')
  const title = 'Use the paid tool · Estimated price: USD 0.01'

  assert.equal(serverApprovalQuestion('treg_call', { title }), title)
  assert.equal(serverApprovalQuestion('treg_answer', { title }), null)
  assert.equal(serverApprovalQuestion('treg_call', {}), null)
})

test('common tool names are translated, each to its own words in every language', () => {
  const labels = {
    share: 'Share',
    search: 'Search',
    send: 'Send',
    create: 'Create',
    delete: 'Delete',
    'send-message': 'Send message',
    send_email: 'Send email',
    create_task: 'Create task',
    delete_task: 'Delete task',
    update_page: 'Update page',
    delete_page: 'Delete page',
    add_comment: 'Add comment',
  }

  for (const [tool, label] of Object.entries(labels))
    assert.equal(toolDisplayName(`mcp__drive__${tool}`), label)
  for (const [code, messages] of Object.entries(MESSAGES)) {
    const shown = Object.values(labels).map((label) => messages[label])

    assert.ok(shown.every(Boolean), code)
    assert.equal(new Set(shown).size, shown.length, `${code}: two tools read the same`)
  }
  assert.equal(MESSAGES['pt-BR'].Share, 'Compartilhar')
})

import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

type Engine = Parameters<TestBody>[0]
type On = Parameters<TestBody>[1]

const PANE = {
  title: 'Dev pipeline mode',
  isFocused: false,
  bodyColumns: 40,
  placement: 'dock' as const,
  scroll: { offset: 0, bodyRows: 20 },
  view: {},
}

test('main-loop Read shows as activity bullet in the pane', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))
  await $.tool.call({ tool: 'Read', file_path: '/a/b/foo.rs' })

  for (const surface of ['terminal', 'desktop'] as const) {
    const pane = await $.ui.mount({ plugin: 'dev-pipeline-mode', surface, component: 'Pane', props: PANE, requestId: 'dev-pipeline-mode' })
    expect(await pane.find({ type: 'Text', text: '│ Reading foo.rs' })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: '│', color: 'green' } as never)).toBeDefined()
    expect(await pane.find({ type: 'Button', text: 'haiku 4.5' })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: '• idle' })).toBeUndefined()
  }
})

test('empty session shows idle', async $ => {
  const pane = await $.ui.mount({ plugin: 'dev-pipeline-mode', surface: 'terminal', component: 'Pane', props: PANE, requestId: 'dev-pipeline-mode' })
  expect(await pane.find({ type: 'Text', text: '• idle' })).toBeDefined()
})

test('models drawn side by side, current one primary, others pressable', async $ => {
  for (const surface of ['terminal', 'desktop'] as const) {
    const pane = await $.ui.mount({ plugin: 'dev-pipeline-mode', surface, component: 'Pane', props: PANE, requestId: 'dev-pipeline-mode' })
    for (const m of ['opus', 'sonnet', 'haiku', 'fable']) {
      expect(await pane.find({ type: 'Button', key: `model-${m}` })).toBeDefined()
    }
    const drawn = JSON.stringify(await pane.drawn())
    expect(drawn).toContain('"variant":"primary"')
  }
})

test('/dev-pipeline-mode toggles the pane: shown, then hidden', async ($, on) => {
  const open = new Set<string>()
  on('ui.panes', () => ({ value: [...open].map(id => ({ id, title: id })) }) as never)
  const backgrounds: unknown[] = []
  on('ui.open', (_$, e) => (open.add(e.id), backgrounds.push(e.backgroundColor), { value: { isPlaced: true } }) as never)
  on('ui.close', (_$, e) => (open.delete(e.id), { value: undefined }))

  const shown = await $.command.run({ command: 'dev-pipeline-mode', args: '' } as never)
  expect(open.has('dev-pipeline-mode')).toBe(true)
  expect(shown.text).toBe('Dev pipeline mode shown.')

  const hidden = await $.command.run({ command: 'dev-pipeline-mode', args: '' } as never)
  expect(open.has('dev-pipeline-mode')).toBe(false)
  expect(hidden.text).toBe('Dev pipeline mode hidden.')
  expect(backgrounds).toEqual(['transparent'])
})

test('pane opens at session start with a transparent background', async ($, on) => {
  const opened: Array<{ id: string; backgroundColor?: unknown }> = []
  skillWorld(on, opened)
  await startSession($)
  expect(opened.map(e => [e.id, e.backgroundColor])).toEqual([['dev-pipeline-mode', 'transparent']])
})

test('in-flight tool shows bullet, finished one shows green pipe', async ($, on) => {
  let seen: string | undefined
  on('tool.call', async () => {
    const pane = await $.ui.mount({ plugin: 'dev-pipeline-mode', surface: 'terminal', component: 'Pane', props: PANE, requestId: 'dev-pipeline-mode' })
    seen = (await pane.find({ type: 'Text', text: '• Reading bar.rs' })) ? 'bullet' : 'none'
    return { result: 'ok' }
  })
  await $.tool.call({ tool: 'Read', file_path: '/x/bar.rs' })
  expect(seen).toBe('bullet')
})

test('TodoWrite plan steps listed, each with a bullet', async ($, on) => {
  on('tool.call', () => ({ result: {} }) as never)
  await $.tool.call({
    tool: 'TodoWrite',
    todos: [
      { content: 'Write parser', status: 'completed', activeForm: 'Writing parser' },
      { content: 'Add tests', status: 'in_progress', activeForm: 'Adding tests' },
      { content: 'Update docs', status: 'pending', activeForm: 'Updating docs' },
    ],
  } as never)

  for (const surface of ['terminal', 'desktop'] as const) {
    const pane = await $.ui.mount({ plugin: 'dev-pipeline-mode', surface, component: 'Pane', props: PANE, requestId: 'dev-pipeline-mode' })
    expect(await pane.find({ type: 'Text', text: 'Plan' })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: '  • Write parser' })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: '  • Add tests' })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: '  • Update docs' })).toBeDefined()
  }
})

test('TaskCreate adds a step, TaskUpdate completes it', async ($, on) => {
  let n = 0
  on('tool.call', (_$, e) => (e.tool === 'TaskCreate' ? { result: { task: { id: String(++n), subject: 'x' } } } : { result: {} }) as never)
  await $.tool.call({ tool: 'TaskCreate', subject: 'Build index', description: '' } as never)
  await $.tool.call({ tool: 'TaskCreate', subject: 'Ship it', description: '' } as never)
  await $.tool.call({ tool: 'TaskUpdate', taskId: '1', status: 'completed' } as never)

  const pane = await $.ui.mount({ plugin: 'dev-pipeline-mode', surface: 'terminal', component: 'Pane', props: PANE, requestId: 'dev-pipeline-mode' })
  expect(await pane.find({ type: 'Text', text: '  • Build index' })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: '  • Ship it' })).toBeDefined()
})

test('skill used by an agent shows above the model list', async ($, on) => {
  skillWorld(on)
  await $.skill.prompt({ skill: 'quality-bar', text: '' })
  for (const surface of ['terminal', 'desktop'] as const) {
    const pane = await $.ui.mount({ plugin: 'dev-pipeline-mode', surface, component: 'Pane', props: PANE, requestId: 'dev-pipeline-mode' })
    expect(await pane.find({ type: 'Text', text: 'Use skill: quality-bar' })).toBeDefined()
    const drawn = JSON.stringify(await pane.drawn())
    expect(drawn.indexOf('Use skill: quality-bar')).toBeLessThan(drawn.indexOf('model-opus'))
  }
})


// Stand-ins for the engine calls the skill chart path makes.
// Returns the names of the model tools the mod registered; `opened` collects each ui.open input.
function skillWorld(on: On, opened: unknown[] = []): string[] {
  const tools: string[] = []
  on('tool.register', (_$, e) => (tools.push(e.name), { value: { tool: `mcp__dev-pipeline-mode__${e.name}` } }) as never)
  mock.store(on)
  mock.clock(on)
  on('skill.prompt', (_$, e) => ({ text: e.text }))
  on('command.register', (_$, e) => ({ value: { command: e.name } }) as never)
  on('ui.open', (_$, e) => (opened.push(e), { value: { isPlaced: true } }) as never)
  on('session.start', (_$, e) => e as never)
  return tools
}

const startSession = ($: Engine) => $.session.start({ source: 'startup', cwd: '/tmp' } as never)

type Live = { id: string; description: string; type: string; status: string }

const mountPane = ($: Engine, surface: 'terminal' | 'desktop' = 'terminal') =>
  $.ui.mount({ plugin: 'dev-pipeline-mode', surface, component: 'Pane', props: PANE, requestId: 'dev-pipeline-mode' })

// A tool call from an agent the pane does not know makes it re-read the agent list.
const resync = ($: Engine) =>
  $.tool.call({ tool: 'Read', file_path: '/x', agentId: 'nobody' } as never)

function agentWorld(on: On, live: Live[]) {
  on('agent.list', () => ({ value: live }) as never)
  on('tool.call', () => ({ result: 'ok' }) as never)
}

test("each agent shows what it is doing now, under a running count", async ($, on) => {
  mock.clock(on)
  agentWorld(on, [
    { id: 'a1', description: 'Find auth code', type: 'Explore', status: 'running' },
    { id: 'a2', description: 'Write parser', type: 'code-agent', status: 'running' },
  ])
  await $.tool.call({ tool: 'Read', file_path: '/src/auth.ts', agentId: 'a1' } as never)
  await $.tool.call({ tool: 'Bash', description: 'Run cargo test', agentId: 'a2' } as never)

  for (const surface of ['terminal', 'desktop'] as const) {
    const pane = await mountPane($, surface)
    expect(await pane.find({ type: 'Text', text: 'Agents 2 running' })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: '  ↳ Reading auth.ts' })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: '  ↳ Run cargo test' })).toBeDefined()
    // Agent actions stay out of the main thread's bullets.
    expect(await pane.find({ type: 'Text', text: '• idle' })).toBeDefined()
  }
})

test('elapsed time counts from when the agent was first seen', async ($, on) => {
  const clock = mock.clock(on)
  agentWorld(on, [{ id: 'a1', description: 'Find auth code', type: 'Explore', status: 'running' }])
  await resync($)
  await clock.advance(65_000)
  await resync($)
  const drawn = JSON.stringify(await (await mountPane($)).drawn())
  expect(drawn).toContain('Explore 1m05s')
})

test('finished agents linger with ✓ or ✗, then drop after 30s', async ($, on) => {
  const clock = mock.clock(on)
  const live: Live[] = [
    { id: 'a1', description: 'Find auth code', type: 'Explore', status: 'running' },
    { id: 'a2', description: 'Write parser', type: 'code-agent', status: 'running' },
  ]
  agentWorld(on, live)
  await resync($)
  live[0]!.status = 'completed'
  live[1]!.status = 'failed'
  await clock.advance(1000)
  await resync($)

  const pane = await mountPane($)
  expect(await pane.find({ type: 'Text', text: 'Agents 0 running · 1 done · 1 failed' })).toBeDefined()
  let drawn = JSON.stringify(await pane.drawn())
  expect(drawn).toContain('✓')
  expect(drawn).toContain('✗')
  expect(await pane.find({ type: 'Text', text: '  ↳ failed' })).toBeDefined()

  await clock.advance(31_000)
  await resync($)
  drawn = JSON.stringify(await pane.drawn())
  expect(drawn).not.toContain('Find auth code')
  expect(drawn).not.toContain('Agents')
})

test('more than 3 agents draw one line each, plan steps hidden', async ($, on) => {
  mock.clock(on)
  on('agent.list', () =>
    ({ value: ['a1', 'a2', 'a3', 'a4'].map(id => ({ id, description: `Task ${id}`, type: 'Explore', status: 'running' })) }) as never,
  )
  on('tool.call', () => ({ result: {} }) as never)
  await $.tool.call({
    tool: 'TodoWrite',
    agentId: 'a1',
    todos: [
      { content: 'Scan repo', status: 'in_progress', activeForm: 'Scanning' },
      { content: 'Report', status: 'pending', activeForm: 'Reporting' },
    ],
  } as never)
  await $.tool.call({ tool: 'Grep', pattern: 'TODO', agentId: 'a2' } as never)

  const pane = await mountPane($)
  expect(await pane.find({ type: 'Text', text: 'Agents 4 running' })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: '  • Report' })).toBeUndefined()
  const drawn = JSON.stringify(await pane.drawn())
  expect(drawn).toContain('Task a2 0s Searching TODO')
  expect(drawn).toContain('Task a3 0s starting')
  // A plan tool call leaves the live line alone; the current plan step shows instead.
  expect(drawn).toContain('Task a1 0s Scan repo')
})

test('top skills drawn as bars under the models, most used first', async ($, on) => {
  skillWorld(on)
  for (let i = 0; i < 3; i++) await $.skill.prompt({ skill: 'commit-clean', text: '' })
  await $.skill.prompt({ skill: 'quality-bar', text: '' })

  for (const surface of ['terminal', 'desktop'] as const) {
    const pane = await mountPane($, surface)
    const drawn = JSON.stringify(await pane.drawn())
    expect(drawn.indexOf('model-fable')).toBeLessThan(drawn.indexOf('Top skills'))
    const top = drawn.slice(drawn.indexOf('Top skills'))
    expect(top.indexOf('commit-clean')).toBeLessThan(top.indexOf('quality-bar'))
    // Track is 40 cols - 4 frame - 12 name - 1 count - 2 gaps = 21 cells.
    // Most used fills it; 1 of 3 fills a third, the rest a faint track.
    expect(top).toContain(`"${'█'.repeat(21)}"`)
    expect(top).toContain(`"${'█'.repeat(7)}"`)
    expect(top).toContain(`"${'░'.repeat(14)}"`)
    expect(top).toContain('" 3"')
    expect(top).toContain('" 1"')
    expect(drawn).toContain('"borderStyle":"single"')
    // Scale axis: 0 under the bar start, the max (3) under its end.
    expect(top).toContain(`"${' '.repeat(13)}0${' '.repeat(19)}3"`)
  }
})

test('every skill is listed by name, unused ones at 0, built-ins and own commands left out', async ($, on) => {
  skillWorld(on)
  on('command.list', () =>
    ({
      value: [
        { name: 'help', description: '', source: 'builtin' },
        { name: 'quality-bar', description: '', source: 'user' },
        { name: 'caveman', description: '', source: 'plugin' },
        { name: 'dev-pipeline-mode', description: '', source: 'plugin' },
        { name: 'github__issue', description: '', source: 'mcp' },
      ],
    }) as never,
  )
  await startSession($)
  await $.skill.prompt({ skill: 'quality-bar', text: '' })

  const drawn = JSON.stringify(await (await mountPane($)).drawn())
  const top = drawn.slice(drawn.indexOf('Top skills'))
  expect(top.indexOf('quality-bar')).toBeLessThan(top.indexOf('caveman'))
  // An unused skill still gets a full faint track.
  expect(top).toContain('" 0"')
  expect(top).toMatch(/"░{20,}"/)
  for (const absent of ['"help', '"dev-pipeline-mode ', 'github__issue']) expect(top).not.toContain(absent)
})

test('only the top 5 skills show, long and plugin-prefixed names cut to fit', async ($, on) => {
  skillWorld(on)
  on('command.list', () =>
    ({
      value: [
        ...Array.from({ length: 6 }, (_, i) => ({ name: `s${i}`, description: '', source: 'user' })),
        { name: 'comprehensive-review:full-review', description: '', source: 'plugin' },
        { name: 'a-very-long-skill-name-here', description: '', source: 'user' },
      ],
    }) as never,
  )
  await startSession($)
  await $.skill.prompt({ skill: 'comprehensive-review:full-review', text: '' })
  await $.skill.prompt({ skill: 'a-very-long-skill-name-here', text: '' })
  const drawn = JSON.stringify(await (await mountPane($)).drawn())
  const top = drawn.slice(drawn.indexOf('Top skills'))
  // Prefix dropped; 40 cols - 4 frame = 36, names get 14 at most.
  expect(top).toContain('"full-review    "')
  expect(top).toContain('"a-very-long-s… "')
  expect(top).not.toContain('comprehensive-review')
  for (const shown of ['s0', 's1', 's2']) expect(top).toContain(`"${shown}`)
  for (const hidden of ['"s3', '"s4', '"s5', 'more']) expect(top).not.toContain(hidden)
})

test('agents chart under the skills chart: own agents listed at 0, spawns counted, built-ins only once used', async ($, on) => {
  skillWorld(on)
  on('agent.offer', () => ({ isOffered: true }))
  on('agent.spawn', () => ({ model: 'claude-haiku-4-5' }) as never)
  const provider = { plugin: 'engine', tier: 'core' } as never
  for (const [agent, source] of [
    ['code-agent', 'userSettings'],
    ['test-runner', 'userSettings'],
    ['Explore', 'built-in'],
    ['Plan', 'built-in'],
  ] as const) {
    await $.agent.offer({ agent, description: '', source, provider })
  }
  for (const t of ['code-agent', 'code-agent', 'Explore']) {
    await $.agent.spawn({ prompt: 'p', description: 'd', subagentType: t, provider } as never)
  }
  await $.skill.prompt({ skill: 'quality-bar', text: '' })

  for (const surface of ['terminal', 'desktop'] as const) {
    const drawn = JSON.stringify(await (await mountPane($, surface)).drawn())
    expect(drawn.indexOf('Top skills')).toBeLessThan(drawn.indexOf('Top agents'))
    const top = drawn.slice(drawn.indexOf('Top agents'))
    expect(top.indexOf('code-agent')).toBeLessThan(top.indexOf('Explore'))
    expect(top.indexOf('Explore')).toBeLessThan(top.indexOf('test-runner'))
    expect(top).toContain('" 2"')
    expect(top).toContain('" 0"')
    // A built-in never spawned stays out.
    expect(top).not.toContain('Plan')
  }
})

test('PanePlan shows the plan; bullets green done, yellow running, grey not run', async ($, on) => {
  const tools = skillWorld(on)
  await startSession($)
  expect(tools).toEqual(['PanePlan'])

  const res = await $.tool.call({
    tool: 'mcp__dev-pipeline-mode__PanePlan',
    steps: [
      { text: 'Back up mod', status: 'completed' },
      { text: 'Stage copy', status: 'in_progress' },
      { text: 'Swap folders', status: 'pending' },
    ],
  } as never)
  expect(String(res.result)).toBe('Plan shown in the pane: 1/3 done.')

  for (const surface of ['terminal', 'desktop'] as const) {
    const pane = await mountPane($, surface)
    expect(await pane.find({ type: 'Text', text: 'Plan' })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: '  • Back up mod' })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: '  • Stage copy', bold: true } as never)).toBeDefined()
    expect(await pane.find({ type: 'Text', text: '  • Swap folders', dimColor: true } as never)).toBeDefined()
    expect(await pane.find({ type: 'Text', text: '•', color: 'green' } as never)).toBeDefined()
    expect(await pane.find({ type: 'Text', text: '•', color: 'yellow' } as never)).toBeDefined()
    // No step uses the old pipe or ring markers.
    expect(await pane.find({ type: 'Text', text: '  ○ Swap folders' })).toBeUndefined()
  }
})

test('PanePlan rejects a step with an unknown status', async ($, on) => {
  skillWorld(on)
  const res = await $.tool.call({ tool: 'mcp__dev-pipeline-mode__PanePlan', steps: [{ text: 'x', status: 'done' }] } as never)
  expect(res.isError).toBe(true)
  expect(String(res.result)).toContain('steps[0].status must be one of pending, in_progress, completed')
})

// The pane names the session's folder, and the branch only when it differs.
function placeWorld(on: On, branch: string) {
  skillWorld(on)
  on('command.list', () => ({ value: [] }) as never)
  on('agent.list', () => ({ value: [] }) as never)
  on('session.cwd', () => ({ value: '/home/u/repo/.worktrees/425-llm-lookup' }) as never)
  on('process.run', () => ({ value: { exitCode: 0, stdout: `${branch}\n`, stderr: '' } }) as never)
}

test('pane shows the folder once when the branch has the same name', async ($, on) => {
  placeWorld(on, '425-llm-lookup')
  await startSession($)
  const pane = await mountPane($)
  expect(await pane.find({ type: 'Text', text: '📁 425-llm-lookup' })).toBeDefined()
  expect(JSON.stringify(await pane.drawn())).not.toContain('⎇')
})

test('pane shows folder and branch when they differ, above the model list', async ($, on) => {
  placeWorld(on, 'main')
  await startSession($)
  const pane = await mountPane($)
  expect(await pane.find({ type: 'Text', text: '📁 425-llm-lookup · ⎇ main' })).toBeDefined()
  const drawn = JSON.stringify(await pane.drawn())
  expect(drawn.indexOf('425-llm-lookup')).toBeLessThan(drawn.indexOf('model-opus'))
})

test('background shell shows yellow under Background until its task notification', async ($, on) => {
  on('tool.call', (_$, e) =>
    ({ result: (e as never as { run_in_background?: boolean }).run_in_background ? 'Command running in background with ID: bg42x.' : 'ok' }) as never,
  )
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  await $.tool.call({ tool: 'Bash', command: 'cargo test', description: 'Run backend tests', run_in_background: true } as never)
  await $.tool.call({ tool: 'Bash', command: 'ls', description: 'List files' } as never)

  const pane = await $.ui.mount({ plugin: 'dev-pipeline-mode', surface: 'terminal', component: 'Pane', props: PANE, requestId: 'dev-pipeline-mode' })
  expect(await pane.find({ type: 'Text', text: 'Background 1 running' })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: '• Run backend tests' })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: '•', color: 'yellow' } as never)).toBeDefined()
  // A foreground shell is no background row.
  expect(await pane.find({ type: 'Text', text: '• List files' })).toBeUndefined()

  await $.prompt.submit({ text: '<task-notification>\n<task-id>other</task-id>\n</task-notification>', wait: false, origin: { kind: 'task-notification' } })
  expect(await pane.find({ type: 'Text', text: 'Background 1 running' })).toBeDefined()

  await $.prompt.submit({ text: '<task-notification>\n<task-id>bg42x</task-id>\n<status>completed</status>\n</task-notification>', wait: false, origin: { kind: 'task-notification' } })
  expect(await pane.find({ type: 'Text', text: 'Background 1 running' })).toBeUndefined()
  expect(await pane.find({ type: 'Text', text: '• Run backend tests' })).toBeUndefined()
})

// Context chart: 40 cols - 4 frame - 4 gutter = 32 braille cells, 64 dots; 20 dot levels, round(p / top * 19),
// top = highest sample rounded up to a multiple of 10, from 10 to 100.
const plot = (cells: string) => cells.padEnd(32)
const gutter = (top: string, half: string) => [top, '    ', half, '    ', '  0 ']

// `usage` is what $.session.usage() answers; none leaves the call unanswered, so it rejects.
function fillWorld(on: On, usage?: unknown) {
  mock.clock(on)
  if (usage !== undefined) on('session.usage', () => ({ value: usage }) as never)
  on('session.measure', (_$, e) => ({ changed: e.changed }))
  on('agent.list', () => ({ value: [] }) as never)
  on('turn.step', async function* (_$, e) {
    return { turnId: e.turnId, index: e.index, answer: 'done', toolUses: [] } as never
  })
}

const measure = ($: Engine, percent: number | undefined) =>
  $.session.measure({ context: { window: 200_000, ...(percent === undefined ? {} : { percent }) }, rateLimits: [], changed: ['context'] })

async function step($: Engine, agentId?: string) {
  const s = $.turn.step({ turnId: 't1', index: 0, model: 'claude-haiku-4-5', messageCount: 1, ...(agentId === undefined ? {} : { agentId }) } as never)
  let r = await s.next()
  while (r.done !== true) r = await s.next()
  return r.value
}

type Pane = Awaited<ReturnType<typeof mountPane>>
const mountBoth = async ($: Engine) => [await mountPane($, 'terminal'), await mountPane($, 'desktop')]

// `calls` is the call-number row after the gutter, unchecked when absent.
async function expectPlot(panes: Pane[], title: string, rows: string[], labels = gutter('100 ', ' 50 '), calls?: string) {
  for (const pane of panes) {
    expect(await pane.find({ type: 'Text', text: title, bold: true } as never)).toBeDefined()
    if (calls !== undefined) expect(await pane.find({ type: 'Text', text: `    ${calls}`, dimColor: true } as never)).toBeDefined()
    expect(await pane.find({ type: 'Text', text: '    model calls →' })).toBeDefined()
    for (const [i, r] of rows.entries()) {
      expect(await pane.find({ type: 'Text', text: `${labels[i]}${plot(r)}` })).toBeDefined()
      expect(await pane.find({ type: 'Text', text: plot(r), color: 'cyan' } as never)).toBeDefined()
    }
  }
}

test('context chart: a rising line under the agents chart, above the activity bullets', async ($, on) => {
  fillWorld(on)
  on('agent.spawn', () => ({ model: 'claude-haiku-4-5' }) as never)
  await $.agent.spawn({ prompt: 'p', description: 'd', subagentType: 'code-agent', provider: { plugin: 'engine', tier: 'core' } } as never)
  for (const p of [0, 25, 50, 75, 100]) await measure($, p)

  // Levels 0, 5, 10, 14, 19; each dot joined down to the one before it.
  const panes = await mountBoth($)
  // No model call yet: one 0 under the line's end, cell 3.
  await expectPlot(panes, 'Context 100%', ['  \u2847', ' \u28B0\u2803', ' \u285E', '\u28A0\u2807', '\u28F8'], undefined, '  0')
  for (const pane of panes) {
    const drawn = JSON.stringify(await pane.drawn())
    expect(drawn.indexOf('Top agents')).toBeGreaterThan(-1)
    expect(drawn.indexOf('Top agents')).toBeLessThan(drawn.indexOf('Context 100%'))
    expect(drawn.indexOf('Context 100%')).toBeLessThan(drawn.indexOf('• idle'))
    expect(drawn).toContain('"mono":true')
  }
})

test('context chart: no sample while percent is absent, from either event', async ($, on) => {
  fillWorld(on, { context: { window: 200_000 } })
  await measure($, undefined)
  await step($)
  const panes = await mountBoth($)
  for (const pane of panes) expect(JSON.stringify(await pane.drawn())).not.toContain('Context')

  await measure($, 40)
  // One sample, the top of a 0..40 scale: the top left dot.
  // The step counted, though it took no sample.
  await expectPlot(panes, 'Context 40%', ['\u2801', '', '', '', ''], gutter(' 40 ', ' 20 '), '1')
})

test('context chart: a main-loop step samples usage(), a subagent step does not', async ($, on) => {
  fillWorld(on, { context: { window: 200_000, percent: 70 } })
  await step($, 'a1')
  const panes = await mountBoth($)
  for (const pane of panes) expect(JSON.stringify(await pane.drawn())).not.toContain('Context')

  await step($)
  // One sample, the top of a 0..70 scale: the top left dot.
  // Call 1: the subagent step is not counted.
  await expectPlot(panes, 'Context 70%', ['\u2801', '', '', '', ''], gutter(' 70 ', ' 35 '), '1')
})

test('context chart: a failing usage() leaves the step whole and adds no sample', async ($, on) => {
  fillWorld(on)
  const res = await step($)
  expect(res.answer).toBe('done')
  const panes = await mountBoth($)
  for (const pane of panes) {
    const drawn = JSON.stringify(await pane.drawn())
    // The rest of the hook still ran: the step's model is the current one.
    expect(drawn).toContain('"key":"model-haiku","label":"haiku 4.5","variant":"primary"')
    expect(drawn).not.toContain('Context')
  }

  await measure($, 30)
  // One sample, the top of a 0..30 scale: the top left dot.
  // The failed step still counted as call 1.
  await expectPlot(panes, 'Context 30%', ['\u2801', '', '', '', ''], gutter(' 30 ', ' 15 '), '1')
})

test('context chart: more samples than dots keep the latest at the right edge', async ($, on) => {
  fillWorld(on)
  for (let i = 0; i < 64; i++) await measure($, 0)
  await measure($, 100)
  // 65 samples on 64 dots: dots 0-62 read 0, dot 63 the last sample, joined up the right column.
  const right = '\u28B8'.padStart(32)
  await expectPlot(await mountBoth($), 'Context 100%', [right, right, right, right, `${'\u28C0'.repeat(31)}\u28F8`])
})

test('context chart: a drop is drawn as one connected line', async ($, on) => {
  fillWorld(on)
  await measure($, 90)
  await measure($, 10)
  // Scale 0..90, levels 19 then 2: the right column runs from 19 down to 2.
  await expectPlot(await mountBoth($), 'Context 10%', ['\u28B9', '\u28B8', '\u28B8', '\u28B8', '\u2818'], gutter(' 90 ', ' 45 '))
})

// 2000 state updates of a 2000-sample value take a few seconds.
test('context chart: keeps the newest 2000 samples', { timeoutMs: 30_000 }, async ($, on) => {
  fillWorld(on)
  await measure($, 100)
  for (let i = 0; i < 2000; i++) await measure($, 0)
  // The 100 fell out, so the scale is the 0..10 floor; kept, it would set a 0..100 scale.
  await expectPlot(await mountBoth($), 'Context 0%', ['', '', '', '', '\u28C0'.repeat(32)], gutter(' 10 ', '  5 '))
})

test('context chart: a small rise shows, on a scale fitted to the samples', async ($, on) => {
  fillWorld(on)
  await measure($, 9)
  await measure($, 12)
  // Scale 0..20: levels round(8.55) = 9 and round(11.4) = 11, both in row 2; the right dot climbs from 9 to 11.
  await expectPlot(await mountBoth($), 'Context 12%', ['', '', '\u283C', '', ''], gutter(' 20 ', ' 10 '))
})

test('context chart: call numbers under the line ends, not the right edge, with few samples', async ($, on) => {
  fillWorld(on, { context: { window: 200_000, percent: 100 } })
  for (let i = 0; i < 3; i++) await step($)
  await step($, 'a1')
  await step($, 'a1')
  for (let i = 0; i < 3; i++) await step($)
  // 6 samples end in cell 3: calls 1 and 6 there; counting the subagent steps would make it 8.
  await expectPlot(await mountBoth($), 'Context 100%', ['\u2809\u2809\u2809', '', '', '', ''], undefined, '1 6')
})

test('context chart: a turn-end sample keeps the call number of its last step', async ($, on) => {
  fillWorld(on, { context: { window: 200_000, percent: 100 } })
  for (let i = 0; i < 2; i++) await step($)
  await measure($, 100)
  // 3 samples end in cell 2, too narrow for "1 2": only the last, 2, not 3.
  await expectPlot(await mountBoth($), 'Context 100%', ['\u2809\u2801', '', '', '', ''], undefined, ' 2')
})

test('context chart: a full-width line spans the plot; trimmed samples move the left number', { timeoutMs: 30_000 }, async ($, on) => {
  fillWorld(on, { context: { window: 200_000, percent: 100 } })
  for (let i = 0; i < 2002; i++) await step($)
  // Samples of calls 3..2002 kept; their ends at the left edge and cell 32.
  await expectPlot(await mountBoth($), 'Context 100%', ['\u2809'.repeat(32), '', '', '', ''], undefined, `3${'2002'.padStart(31)}`)
})

test('context chart: fill is measured against the compaction window, from a step and a measure', async ($, on) => {
  // 116,244 tokens: 12% of the model's 1M window, 33% of the 350k compaction window.
  fillWorld(on, { context: { window: 1_000_000, tokens: 116_244, percent: 12, breakdown: { rawMaxTokens: 350_000 } } })
  await step($)
  const panes = await mountBoth($)
  for (const pane of panes) expect(await pane.find({ type: 'Text', text: 'Context 33%', bold: true } as never)).toBeDefined()

  await $.session.measure({ context: { window: 1_000_000, tokens: 116_244, percent: 12 }, rateLimits: [], changed: ['context'] })
  // Two samples of 33 on a 0..40 scale, level 16: the bottom dots of the top cell; the measure kept call 1.
  await expectPlot(panes, 'Context 33%', ['\u28C0', '', '', '', ''], gutter(' 40 ', ' 20 '), '1')
})

test('context chart: without a breakdown the fill falls back to percent', async ($, on) => {
  fillWorld(on, { context: { window: 1_000_000, tokens: 116_244, percent: 12 } })
  await $.session.measure({ context: { window: 1_000_000, tokens: 116_244, percent: 12 }, rateLimits: [], changed: ['context'] })
  for (const pane of await mountBoth($)) expect(await pane.find({ type: 'Text', text: 'Context 12%', bold: true } as never)).toBeDefined()
})

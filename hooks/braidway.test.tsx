import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

declare const setTimeout: (fn: (value?: unknown) => void, ms: number) => unknown

const PANE = {
  plugin: 'braidway',
  component: 'Pane',
  requestId: 'braidway',
  props: {
    title: 'Braidway',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const user = (uuid: string, parentUuid: string | null, content: unknown, more = {}) =>
  JSON.stringify({ type: 'user', uuid, parentUuid, message: { role: 'user', content }, ...more })
const reply = (uuid: string, parentUuid: string, more = {}) =>
  JSON.stringify({ type: 'assistant', uuid, parentUuid, message: { role: 'assistant', content: [] }, ...more })
const human = { origin: { kind: 'human' } }

// u1 → a1 → u2 → a2 was rewound to a1, then u3 → a3 (which asked a question)
// → its answer → u4.
const FILE =
  [
    JSON.stringify({ type: 'ai-title', aiTitle: 'Forked talk' }),
    user('u1', null, 'first question', human),
    reply('a1', 'u1'),
    user('u2', 'a1', 'second question', human),
    reply('a2', 'u2'),
    user('u3', 'a1', 'the other way', human),
    JSON.stringify({
      type: 'assistant',
      uuid: 'a3',
      parentUuid: 'u3',
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Two ways to build it.\nMore detail.' },
          {
            type: 'tool_use',
            id: 'x',
            name: 'AskUserQuestion',
            input: {
              questions: [
                { question: 'Which library?', options: [{ label: 'React' }, { label: 'Vue' }] },
              ],
            },
          },
        ],
      },
    }),
    reply('side', 'a3', { isSidechain: true }),
    user('t1', 'a3', [{ type: 'tool_result', tool_use_id: 'x', content: 'The person picked "Vue".' }]),
    user('n1', 't1', '<task-notification>done</task-notification>', { origin: { kind: 'task-notification' } }),
    user('u4', 'n1', [{ type: 'text', text: 'follow   up' }], human),
  ].join('\n') + '\n'

// The rows the session holds for the path in use: u1, a1, u3, a3, t1, u4.
const ROWS = [
  { role: 'user', text: 'first question', toolUses: [], handle: 'h0' },
  { role: 'assistant', text: 'ok', toolUses: [], handle: 'h1' },
  { role: 'user', text: 'the other way', toolUses: [], handle: 'h2' },
  { role: 'assistant', text: 'Two ways to build it.', toolUses: [], handle: 'h3' },
  { role: 'user', text: '', toolUses: [], toolResults: [{ tool_use_id: 'x', text: 'Vue', isError: false }], handle: 'h4' },
  { role: 'user', text: 'follow up', toolUses: [], handle: 'h5' },
] as const

type Seen = { fills: string[]; loads: number[]; asked: string[]; forks: unknown[] }

const world = (
  on: Parameters<TestBody>[1],
  // What the session holds, when a test changes it; and whether a load is answered or left unswapped.
  more: { rows?: () => readonly unknown[]; isLoaded?: boolean; file?: string } = {},
): Seen => {
  const seen: Seen = { fills: [], loads: [], asked: [], forks: [] }
  const file = more.file ?? FILE
  on('command.register', () => ({ value: { command: 'braidway' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.scroll', () => ({}))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.info', () => ({ value: { transcriptPath: '/p/s1.jsonl' } }) as never)
  on('session.id', () => ({ value: 's1' }) as never)
  on('session.messages', () => ({ value: more.rows?.() ?? ROWS }) as never)
  on('session.load', (_, e, next) => {
    seen.loads.push(e.messages?.length ?? -1)

    return more.isLoaded ? ({ id: 's1' } as never) : next(e)
  })
  on('prompt.fill', (_, e) => {
    seen.fills.push(e.text)

    return { isFilled: true }
  })
  on('model.complete', (_, e) => {
    seen.asked.push(String(e.prompt))
    if ((e as { from?: unknown }).from !== undefined) seen.forks.push((e as { from?: unknown }).from)

    return {
      value: {
        isAnswered: true,
        // A recap is asked for as JSON; the roads come back as bare lines.
        text: String(e.prompt).includes('{"recap"')
          ? '{"recap": "You were choosing a library and had picked Vue."}'
          : '1. Go deeper on Vue\n- "Switch back to React"\nShip it as is\n',
        usage: {},
        model: 'haiku',
      },
    } as never
  })
  on('fs.stat', () => ({
    value: { kind: 'file', size: file.length, mtimeMs: 1, isLink: false, version: 1 },
  }))
  on('fs.list', () => ({
    value: [{ name: 's1.jsonl', kind: 'file', size: file.length, mtimeMs: 1, isLink: false }],
  }))
  on('fs.read', (_, e) => ({
    value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)),
  }))

  return seen
}

test('forks, a question asked and the paths ahead are drawn as roads', async ($, on) => {
  const seen = world(on)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'braidway-pane', args: '' } as never)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  // Off and on again: the second press waits for the newest turn's paths.
  await ui.press({ key: 'auto' })
  await ui.press({ key: 'auto' })
  const texts = (await ui.findAll({ type: 'Text' })).map(one => one.text)
  const rows = (await ui.findAll({ type: 'Button' })).map(one => one.text)

  expect(texts).toContain('Forked talk')
  expect(texts).toContain('4 prompts · 1 fork · 2 decision points · session 1/1')
  expect(rows).toContain('  ◆ first question ⑂2')
  expect(rows).toContain('  ├─○ second question')
  expect(rows).toContain('  ◆ the other way')
  expect(rows).toContain('  ├┄◇ React  (Which library?)')
  expect(rows).toContain('  ◉ follow up')
  // The model's three lines, their numbering and quotes dropped, hang off the head.
  expect(rows).toContain('  ├┄◇ Go deeper on Vue')
  expect(rows).toContain('  ├┄◇ Switch back to React')
  expect(rows).toContain('  ╰┄◇ Ship it as is')
  expect(seen.asked[0]).toMatch(/PERSON: follow up/)

  // A road off the newest turn goes to the prompt box, the conversation as it is.
  await ui.press({ key: 'g:u4:1' })
  expect(seen.fills).toEqual(['Switch back to React'])
  expect(seen.loads).toEqual([])
  await ui.unmount()
})

test('branching at a prompt rewinds to just ahead of it', async ($, on) => {
  const seen = world(on)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'braidway-pane', args: '' } as never)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  await ui.press({ key: 'n:u3' })
  expect((await ui.find({ type: 'Text', text: /Two ways/ }))?.text).toBe(
    '↳ Two ways to build it. More detail. · 1 tool call',
  )
  // The kit has no conversation to swap, so the rewind stops at the load it
  // asked for: u1 and a1 kept, u3 and all after it left behind.
  await ui.press({ key: 'branch' })
  expect(seen.loads).toEqual([2])
  expect((await ui.find({ type: 'Text', text: /Not rewound/ }))?.text).toMatch(/Not rewound/)

  // A prompt left behind is sent again where its branch left the path: ahead of u3.
  await ui.press({ key: 'n:u2' })
  await ui.press({ key: 'branch' })
  expect(seen.loads).toEqual([2, 2])

  // The answer passed over is taken from the end of the turn that asked: ahead of u4.
  await ui.press({ key: 'g:u3:0' })
  expect(seen.loads).toEqual([2, 2, 5])
  expect(seen.fills).toEqual([])
  await ui.unmount()
})

test('the map: the bridge comes up, the state goes out, and what the page did comes in', async ($, on) => {
  const seen = world(on)
  const pushed: { type: string; id?: string; parts?: unknown[]; nodes?: { id: string; roads: { text: string; kids?: unknown[]; isDeep?: boolean; preview?: { text: string; lands: string } }[]; via: string; isHead: boolean }[]; charting?: string }[] = []
  const sent: string[] = []
  const said = (value: unknown) => ({ stream: 'stdout' as const, text: `${JSON.stringify(value)}\n` })
  on('clock.sleep', () => ({ value: undefined }) as never)
  on('store.get', () => ({ value: undefined }) as never)
  on('store.set', () => ({ value: undefined }) as never)
  on('store.keys', () => ({ value: [] }) as never)
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }) as never)
  on('process.spawn', async function* () {
    yield said({ ready: true, port: 4711, token: 'k'.repeat(24) })
    yield said({ viewers: 1 })
    yield said({ act: { type: 'fill', text: 'from the map' } })
    // The page asks to look down a road once it has been shown the roads.
    for (let turn = 0; turn < 500 && !pushed.some(one => one.nodes?.[3]?.roads.length === 3); turn++)
      await new Promise(done => setTimeout(done, 2))
    yield said({ act: { type: 'look', id: 'u4', path: [1] } })
    for (let turn = 0; turn < 500 && !pushed.some(one => (one.nodes?.[3]?.roads[1]?.kids?.length ?? 0) > 0); turn++)
      await new Promise(done => setTimeout(done, 2))
    // The page reads a turn's whole reply, then races two roads to see where each lands.
    yield said({ act: { type: 'read', id: 'u3' } })
    yield said({ act: { type: 'race', id: 'u4', picks: [0, 2] } })
    for (let turn = 0; turn < 500 && !pushed.some(one => one.nodes?.[3]?.roads[2]?.preview); turn++)
      await new Promise(done => setTimeout(done, 2))
    yield said({ act: { type: 'send', text: 'Switch back to React' } })
    // Last, the roads charted again by the session's own model, the whole conversation before it.
    yield said({ act: { type: 'deep' } })

    return { value: { code: 0, signal: null } }
  } as never)
  on('http.fetch', (_, e) => {
    pushed.push(JSON.parse(String(e.init?.body)))

    return { value: { status: 200, ok: true, headers: {}, text: 'ok' } } as never
  })
  on('prompt.submit', (_, e) => {
    sent.push(e.text)

    return { text: e.text } as never
  })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const opened = await $.command.run({ command: 'braidway', args: '' } as never)
  expect(JSON.stringify(opened)).toMatch(/127\.0\.0\.1:4711\/\?t=kkkk/)
  for (let turn = 0; turn < 400 && !pushed.some(one => one.nodes?.[3]?.roads[0]?.isDeep); turn++)
    await new Promise(done => setTimeout(done, 2))
  // The whole reply of the turn asked about, in order: its text, then the tool it called.
  expect(pushed.find(one => one.type === 'reply')).toEqual({
    type: 'reply',
    id: 'u3',
    parts: [{ text: 'Two ways to build it.\nMore detail.' }, { tools: ['AskUserQuestion'] }],
    edits: [],
  })
  // Each raced road holds the session's own model's answer to it; the one not picked holds none.
  const raced = pushed.filter(one => one.nodes?.[3]?.roads[2]?.preview).at(-1)?.nodes?.[3]?.roads ?? []
  expect(raced.map(road => road.preview !== undefined)).toEqual([true, false, true])
  expect(seen.asked.filter(one => one.includes('wants to see where it would lead')).length).toBe(2)
  const looked = pushed.filter(one => (one.nodes?.[3]?.roads[1]?.kids?.length ?? 0) > 0).at(-1)
  expect(looked?.nodes?.[3]?.roads[1]?.kids?.length).toBe(3)
  const deep = pushed.at(-1)?.nodes?.[3]?.roads ?? []
  expect(deep.map(road => road.isDeep)).toEqual([true, true, true])
  expect(seen.forks).toEqual([{}, {}, {}])
  // The digest names the tools a turn used and the roads already passed over.
  expect(seen.asked.find(one => one.includes('imagined'))).toMatch(/tools used: AskUserQuestion/)

  const states = pushed.filter(one => one.type === 'state' && !one.nodes?.[3]?.roads[0]?.isDeep)
  const last = states.at(-1)
  expect(last?.nodes?.map(node => node.id)).toEqual(['u1', 'u2', 'u3', 'u4'])
  // The answer passed over at u3 is a road not taken there; the head's are open.
  expect(last?.nodes?.[2]?.roads.map(road => road.text)).toEqual([
    'Going back to "Which library?": go with "React" instead.',
  ])
  const head = last?.nodes?.[3]
  expect(head?.isHead).toBe(true)
  expect(head?.roads.map(road => road.text)).toEqual(['Go deeper on Vue', 'Switch back to React', 'Ship it as is'])
  expect(seen.asked.find(one => one.includes('imagined'))).toMatch(/PERSON \(imagined, not sent yet\): Switch back to React/)
  expect(seen.fills).toEqual(['from the map'])
  expect(sent).toEqual(['Switch back to React'])
})

test('a branch left behind in the session this one was rewound from is still on the tree', async ($, on) => {
  // s0 went u1 → u2 → u5. A rewind branched it into s1, which holds only the
  // path then in use (u1) and what came after (u3): u2 and u5 are in s0 alone.
  const OLD =
    [
      user('u1', null, 'first question', human),
      reply('a1', 'u1'),
      user('u2', 'a1', 'the road explored first', human),
      reply('a2', 'u2'),
      user('u5', 'a2', 'further down that road', human),
    ].join('\n') + '\n'
  const NEW =
    [
      user('u1', null, 'first question', human),
      reply('a1', 'u1'),
      JSON.stringify({ type: 'derived-from', sessions: [{ id: 'session-zero', via: 'branch' }] }),
      user('u3', 'a1', 'the road taken instead', human),
    ].join('\n') + '\n'
  const fileOf = (path: string) => (path.endsWith('session-zero.jsonl') ? OLD : NEW)
  on('command.register', () => ({ value: { command: 'braidway' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.scroll', () => ({}))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.info', () => ({ value: { transcriptPath: '/p/session-one.jsonl' } }) as never)
  on('model.complete', () => ({ value: { isAnswered: false, reason: 'empty-reply', usage: {} } }) as never)
  on('fs.stat', (_, e) => ({
    value: { kind: 'file', size: fileOf(e.path).length, mtimeMs: 1, isLink: false, version: 1 },
  }))
  on('fs.list', () => ({
    value: [{ name: 'session-one.jsonl', kind: 'file', size: 1, mtimeMs: 1, isLink: false }],
  }))
  on('fs.read', (_, e) => ({
    value: fileOf(e.path).slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? 1e9)),
  }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'braidway-pane', args: '' } as never)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const rows = (await ui.findAll({ type: 'Button' })).map(one => one.text)

  expect(rows).toContain('  ◆ first question ⑂2')
  expect(rows).toContain('  ├─○ the road explored first')
  expect(rows).toContain('  │ ○ further down that road')
  expect(rows).toContain('  ◉ the road taken instead')
  await ui.unmount()
})

test('the map: a goal, a pin, a road turned down, the sessions, a copy, and a race for real', async ($, on) => {
  const seen = world(on)
  type Pushed = {
    type: string
    goal?: string
    pins?: Record<string, string>
    isGit?: boolean
    spent?: { small: number[]; main: number[] }
    list?: { id: string; title: string; turns: number }[]
    replies?: Record<string, unknown[]>
    nodes?: { id: string; roads: { text: string; lead: string; preview?: { text: string; lands: string; isReal?: boolean; isRunning?: boolean } }[] }[]
  }
  const pushed: Pushed[] = []
  const spawned: { subagentType?: string; prompt: string }[] = []
  const said = (value: unknown) => ({ stream: 'stdout' as const, text: `${JSON.stringify(value)}\n` })
  const until = async (found: () => unknown) => {
    for (let turn = 0; turn < 500 && !found(); turn++) await new Promise(done => setTimeout(done, 2))
  }
  const state = () => pushed.filter(one => one.type === 'state').at(-1)
  on('clock.sleep', () => ({ value: undefined }) as never)
  on('store.get', () => ({ value: undefined }) as never)
  on('store.set', () => ({ value: undefined }) as never)
  on('store.keys', () => ({ value: [] }) as never)
  on('process.run', (_, e) => ({ value: { exitCode: 0, stdout: e.argv[0] === 'git' ? 'true\n' : '', stderr: '' } }) as never)
  on('agent.register', () => ({ value: { agent: 'braidway:racer' } }) as never)
  on('agent.spawn', (_, e) => {
    // The kit hands the spawn over as the Agent tool's call spells it.
    const call = e as unknown as { subagentType?: string; subagent_type?: string; prompt: string }
    spawned.push({ subagentType: call.subagentType ?? call.subagent_type, prompt: call.prompt })

    return { model: 'main', agentId: `racer-${spawned.length}` } as never
  })
  on('turn.complete', (_, e) => ({ text: (e as { answer?: string }).answer ?? '' }) as never)
  on('turn.start', (_, e) => ({ turnId: e.turnId }) as never)
  on('http.fetch', (_, e) => {
    pushed.push(JSON.parse(String(e.init?.body)))

    return { value: { status: 200, ok: true, headers: {}, text: 'ok' } } as never
  })
  let step = 0
  on('process.spawn', async function* () {
    yield said({ ready: true, port: 4711, token: 'k'.repeat(24) })
    yield said({ viewers: 1 })
    await until(() => state()?.nodes?.[3]?.roads.length === 3)
    yield said({ act: { type: 'pin', id: 'u3', on: true, note: 'the turn that mattered' } })
    yield said({ act: { type: 'dismiss', id: 'u4', path: [0] } })
    await until(() => state()?.nodes?.[3]?.roads.length === 2 && state()?.pins?.u3)
    yield said({ act: { type: 'goal', text: 'ship the export this week' } })
    await until(() => state()?.goal === 'ship the export this week' && state()?.nodes?.[3]?.roads.length === 3)
    yield said({ act: { type: 'sessions' } })
    yield said({ act: { type: 'export' } })
    yield said({ act: { type: 'race', id: 'u4', picks: [0, 1], real: true } })
    await until(() => state()?.nodes?.[3]?.roads[1]?.preview?.isRunning)
    step = 1
    await until(() => step === 2)

    return { value: { code: 0, signal: null } }
  } as never)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'braidway', args: '' } as never)
  await until(() => step === 1)

  // A pin and its note are on the map; the road turned down is off it.
  expect(state()?.pins).toEqual({ u3: 'the turn that mattered' })
  // The goal charted the roads again, weighed against it, with the road turned down named.
  const charted = seen.asked.findLast(one => one.includes('ship the export this week')) ?? ''
  expect(charted).toMatch(/Weigh every road against that goal/)
  expect(charted).toMatch(/turned these suggestions down; offer nothing like them: Go deeper on Vue/)
  // The sessions are listed, and a copy gets every turn's reply.
  expect(pushed.find(one => one.type === 'sessions')?.list).toEqual([
    { id: 's1', title: 'Forked talk', turns: 4, at: 1, from: '', first: 'first question' },
  ])
  expect(Object.keys(pushed.find(one => one.type === 'export')?.replies ?? {})).toEqual(['u1', 'u2', 'u3', 'u4'])
  // The map counts its own model calls.
  expect(state()?.spent?.small[0]).toBeGreaterThan(0)

  // A race for real: an agent a road, of the map's own type, each told the conversation and its road.
  expect(state()?.isGit).toBe(true)
  expect(spawned.map(one => one.subagentType)).toEqual(['braidway:racer', 'braidway:racer'])
  expect(spawned[1]?.prompt).toMatch(/PERSON: follow up[\s\S]*The person now sends:\n<<<\nSwitch back to React\n>>>/)
  expect(state()?.nodes?.[3]?.roads.map(road => road.preview?.isRunning)).toEqual([true, true, undefined])

  // One agent takes its first turn, which names it, and finishes: its report lands on its road, marked as real work.
  await $.turn.start({ agentId: 'racer-2', text: spawned[1]?.prompt ?? '', turnId: 't' } as never)
  await $.turn.complete({ agentId: 'racer-2', answer: 'Switched it back.\nChanged app.tsx.\nLANDS: React again, tests green', turnId: 't', reason: 'done' } as never)
  await until(() => state()?.nodes?.[3]?.roads[1]?.preview?.isRunning !== true)
  expect(state()?.nodes?.[3]?.roads[1]?.preview).toEqual({
    text: 'Switched it back.\nChanged app.tsx.',
    lands: 'React again, tests green',
    isReal: true,
  })
  expect(state()?.nodes?.[3]?.roads[0]?.preview?.isRunning).toBe(true)
  step = 2
})

test('the map stands in for the terminal: words as they stream, a wait, a stop, commands, files', async ($, on) => {
  world(on)
  type Pushed = {
    type: string
    text?: string
    done?: boolean
    name?: string
    path?: string
    list?: { name: string }[]
    waiting?: { for: string; tool: string; about: string } | null
    nodes?: { id: string; isHead: boolean }[]
  }
  const pushed: Pushed[] = []
  const wrote: string[] = []
  const stopped: string[] = []
  const said = (value: unknown) => ({ stream: 'stdout' as const, text: `${JSON.stringify(value)}\n` })
  const until = async (found: () => unknown) => {
    for (let turn = 0; turn < 500 && !found(); turn++) await new Promise(done => setTimeout(done, 2))
  }
  const state = () => pushed.filter(one => one.type === 'state').at(-1)
  on('clock.sleep', () => ({ value: undefined }) as never)
  on('clock.after', () => ({ value: undefined }) as never)
  on('store.get', () => ({ value: undefined }) as never)
  on('store.set', () => ({ value: undefined }) as never)
  on('store.keys', () => ({ value: [] }) as never)
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }) as never)
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data' } }) as never)
  on('fs.write', (_, e) => {
    wrote.push((e as { path: string }).path)

    return { value: undefined } as never
  })
  on('command.list', () => ({ value: [{ name: 'compact', description: 'Keep a summary', source: 'builtin' }] }) as never)
  on('command.run', { command: 'compact' }, () => ({ text: 'Compacted.' }) as never)
  on('turn.abort', (_, e) => {
    stopped.push(e.turnId)

    return { value: undefined } as never
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }) as never)
  on('turn.step', async function* () {
    yield { kind: 'text', index: 0, text: 'Hello ' } as never
    yield { kind: 'text', index: 0, text: 'there.' } as never

    return { turnId: 'T1', index: 0, answer: 'Hello there.', toolUses: [], stopReason: 'end_turn', usage: null }
  } as never)
  on('session.state', (_, e) => ({ status: e.status }) as never)
  on('tool.call', () => ({ result: 'ok' }) as never)
  on('http.fetch', (_, e) => {
    pushed.push(JSON.parse(String(e.init?.body)))

    return { value: { status: 200, ok: true, headers: {}, text: 'ok' } } as never
  })
  let step = 0
  on('process.spawn', async function* () {
    yield said({ ready: true, port: 4711, token: 'k'.repeat(24) })
    yield said({ viewers: 1 })
    yield said({ act: { type: 'attach', name: '../../etc/pass wd.txt', base64: 'aGVsbG8=' } })
    yield said({ act: { type: 'command', name: 'compact', args: 'keep the plan' } })
    await until(() => pushed.some(one => one.type === 'ran'))
    step = 1
    await until(() => step === 2)
    yield said({ act: { type: 'stop' } })
    await until(() => stopped.length > 0)
    step = 3
    await until(() => step === 4)

    return { value: { code: 0, signal: null } }
  } as never)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'braidway', args: '' } as never)
  await until(() => step === 1)

  // The page has the session's commands; a file is kept under a safe name; a command's answer comes back.
  expect(pushed.find(one => one.type === 'commands')?.list?.map(one => one.name)).toEqual(['compact'])
  expect(wrote).toEqual(['/data/attached-1-_._etc_pass_wd.txt'])
  expect(pushed.find(one => one.type === 'attached')?.path).toBe('/data/attached-1-_._etc_pass_wd.txt')
  expect(pushed.find(one => one.type === 'ran')).toEqual({ type: 'ran', name: 'compact', text: 'Compacted.' })

  // A turn of the main conversation: its words go to the page as they arrive, then the step is marked landed.
  await $.turn.start({ turnId: 'T1', text: 'go on' } as never)
  const words: string[] = []
  for await (const chunk of $.turn.step({ turnId: 'T1', index: 0, model: 'm', messageCount: 1 } as never))
    if ((chunk as { kind: string }).kind === 'text') words.push((chunk as { text: string }).text)
  expect(words).toEqual(['Hello ', 'there.'])
  await until(() => pushed.some(one => one.type === 'stream' && one.done))
  const streams = pushed.filter(one => one.type === 'stream')
  expect(streams[0]?.text).toBe('Hello ')
  expect(streams.at(-1)).toEqual({ type: 'stream', text: '', done: true })

  // A tool call that needs the person: the map says what waits, and on what.
  await $.tool.call({ tool: 'Bash', command: 'rm -rf build', tool_use_id: 'x1' } as never)
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' } as never)
  await until(() => state()?.waiting)
  expect(state()?.waiting).toEqual({ for: 'permission prompt', tool: 'Bash', about: 'rm -rf build' })
  await $.session.state({ status: 'busy' } as never)
  await until(() => state()?.waiting === null)

  // Stop ends the turn its start named.
  step = 2
  await until(() => step === 3)
  expect(stopped).toEqual(['T1'])

  // A rewind made in the terminal is not played here: the kit has no conversation
  // to swap, so a load of the test's own cannot be answered as the engine answers one.
  step = 4
})

test('the map: what the project taught, a summary, going back, a question answered there, and a road tried for real kept or discarded', async ($, on) => {
  const seen = world(on)
  type Pushed = {
    type: string
    id?: string
    index?: number
    text?: string
    titles?: Record<string, string>
    questions?: unknown[]
    nodes?: { id: string; isHead: boolean; roads: { preview?: { text: string; lands: string; worktree?: string; branch?: string; base?: string; isReal?: boolean } }[] }[]
  }
  const pushed: Pushed[] = []
  const ran: string[] = []
  const queue: unknown[] = []
  let isOver = false
  const said = (value: unknown) => ({ stream: 'stdout' as const, text: `${JSON.stringify(value)}\n` })
  const until = async (found: () => unknown) => {
    for (let turn = 0; turn < 500 && !found(); turn++) await new Promise(done => setTimeout(done, 2))
  }
  const state = () => pushed.filter(one => one.type === 'state').at(-1)
  const head = () => state()?.nodes?.find(node => node.isHead)
  on('clock.sleep', () => ({ value: undefined }) as never)
  on('clock.after', () => ({ value: { cancel: () => undefined } }) as never)
  on('store.get', (_, e) =>
    ({
      value: String((e as { key?: string }).key).startsWith('style:')
        ? { earlier: { took: { deeper: 3, wildcard: 1 }, own: 2, charted: 6 } }
        : undefined,
    }) as never,
  )
  on('store.set', () => ({ value: undefined }) as never)
  on('store.keys', () => ({ value: [] }) as never)
  on('process.run', (_, e) => {
    const argv = e.argv.join(' ')
    ran.push(argv)
    const stdout =
      argv === 'git rev-parse --is-inside-work-tree'
        ? 'true\n'
        : argv === 'git rev-parse HEAD'
          ? 'abc1234def\n'
          : argv === 'git worktree list --porcelain'
            ? 'worktree /repo\nHEAD abc\n\nworktree /repo/.wt/one\nHEAD def\n'
            : argv.includes('diff --stat')
              ? ' app.tsx | 2 +-\n'
              : argv.endsWith('diff abc1234def')
                ? 'diff --git a/app.tsx b/app.tsx\n-old\n+new\n'
                : argv.includes('status --short')
                  ? '?? notes.md\n'
                  : ''

    return { value: { exitCode: 0, stdout, stderr: '' } } as never
  })
  on('agent.register', () => ({ value: { agent: 'braidway:racer' } }) as never)
  const prompts: string[] = []
  on('agent.spawn', (_, e) => {
    prompts.push((e as unknown as { prompt: string }).prompt)

    return { model: 'main' } as never
  })
  on('turn.complete', (_, e) => ({ text: (e as { answer?: string }).answer ?? '' }) as never)
  on('turn.start', (_, e) => ({ turnId: e.turnId }) as never)
  on('http.fetch', (_, e) => {
    pushed.push(JSON.parse(String(e.init?.body)))

    return { value: { status: 200, ok: true, headers: {}, text: 'ok' } } as never
  })
  on('process.spawn', async function* () {
    yield said({ ready: true, port: 4711, token: 'k'.repeat(24) })
    yield said({ viewers: 1 })
    while (!isOver) {
      if (queue.length > 0) yield said({ act: queue.shift() })
      else await new Promise(done => setTimeout(done, 2))
    }

    return { value: { code: 0, signal: null } }
  } as never)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'braidway', args: '' } as never)
  await until(() => head()?.roads.length === 3)

  // The first chart leans on what the project's other conversations taught.
  expect(seen.asked.find(one => one.includes("this project's earlier conversations"))).toMatch(
    /earlier conversations \(6 charts\) they took: deeper 3, challenge 0, sideways 0, zoom-out 0, wildcard 1; and wrote their own 2 times/,
  )

  // A folded stretch is named from what was asked in it.
  queue.push({ type: 'chapters', list: [{ key: 'u1>u3', turns: ['first question', 'the other way'] }] })
  await until(() => pushed.some(one => one.type === 'chapters'))
  expect(seen.asked.find(one => one.includes('stretches of a conversation'))).toMatch(/- first question\n\s+- the other way/)

  // A summary is asked of the session's own model, told the branch left behind.
  queue.push({ type: 'summary' })
  await until(() => pushed.some(one => one.type === 'summary'))
  expect(seen.asked.find(one => one.includes('## Left behind'))).toMatch(/rewound away from:\n- second question/)
  expect(pushed.find(one => one.type === 'summary')?.text).toMatch(/Go deeper on Vue/)

  // A question Claude asks while the map is in front of the person is answered there.
  queue.push({ type: 'seen', visible: true })
  await new Promise(done => setTimeout(done, 20))
  const questions = [{ question: 'Which one?', header: 'Pick', multiSelect: false, options: [{ label: 'A' }, { label: 'B' }] }]
  const call = $.tool.call({ tool: 'AskUserQuestion', questions, tool_use_id: 'q1' } as never)
  await until(() => pushed.some(one => one.type === 'ask'))
  expect(pushed.find(one => one.type === 'ask')).toEqual({ type: 'ask', id: 'q1', questions })
  queue.push({ type: 'answer', id: 'q1', answers: { 'Which one?': 'B' } })
  expect(await call).toEqual({ result: { questions, answers: { 'Which one?': 'B' } } })

  // A road tried for real: the agent says where its work is, the map shows what it changed.
  queue.push({ type: 'race', id: 'u4', picks: [0], real: true })
  await until(() => prompts.length === 1)
  await $.turn.start({ agentId: 'ag1', text: prompts[0] ?? '', turnId: 't' } as never)
  await $.turn.complete({ agentId: 'ag1', answer: 'Did the work.\nWORKTREE: /repo/.wt/one\nBRANCH: `try-one`\nLANDS: it works', turnId: 't', reason: 'done' } as never)
  await until(() => head()?.roads[0]?.preview?.worktree)
  expect(head()?.roads[0]?.preview).toEqual({ text: 'Did the work.', lands: 'it works', isReal: true, worktree: '/repo/.wt/one', branch: 'try-one', base: 'abc1234def' })
  queue.push({ type: 'diff', id: 'u4', index: 0 })
  await until(() => pushed.some(one => one.type === 'diff'))
  expect(pushed.find(one => one.type === 'diff')?.text).toBe(
    'app.tsx | 2 +-\n\nNew files, not yet tracked: notes.md\n\ndiff --git a/app.tsx b/app.tsx\n-old\n+new\n',
  )

  // Discarding removes that worktree and its branch, and no other folder.
  queue.push({ type: 'discard', id: 'u4', index: 0 })
  await until(() => head()?.roads[0]?.preview === undefined)
  expect(ran.filter(one => one.startsWith('git worktree remove') || one.startsWith('git branch -D'))).toEqual([
    'git worktree remove --force /repo/.wt/one',
    'git branch -D try-one',
  ])

  // Going back to a turn ends the conversation there: the load keeps what came before the next prompt.
  queue.push({ type: 'goto', id: 'u3' })
  await until(() => seen.loads.length > 0)
  expect(seen.loads).toEqual([5])
  isOver = true
})

test('a road sent from now links the turn it becomes to the turn it was offered at', async ($, on) => {
  world(on)
  type Node = { id: string; from: { from: string; kind: string; lead: string; text: string } | null }
  const pushed: { type: string; nodes?: Node[] }[] = []
  const sent: string[] = []
  const queue: unknown[] = []
  let isOver = false
  const said = (value: unknown) => ({ stream: 'stdout' as const, text: `${JSON.stringify(value)}\n` })
  const until = async (found: () => unknown) => {
    for (let turn = 0; turn < 500 && !found(); turn++) await new Promise(done => setTimeout(done, 2))
  }
  const nodes = () => pushed.filter(one => one.type === 'state').at(-1)?.nodes ?? []
  on('clock.sleep', () => ({ value: undefined }) as never)
  on('clock.after', () => ({ value: undefined }) as never)
  on('store.get', () => ({ value: undefined }) as never)
  on('store.set', () => ({ value: undefined }) as never)
  on('store.keys', () => ({ value: [] }) as never)
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }) as never)
  on('turn.complete', (_, e) => ({ text: (e as { answer?: string }).answer ?? '' }) as never)
  on('turn.start', (_, e) => ({ turnId: e.turnId }) as never)
  on('prompt.submit', (_, e) => {
    sent.push(e.text)

    return { text: e.text } as never
  })
  on('http.fetch', (_, e) => {
    pushed.push(JSON.parse(String(e.init?.body)))

    return { value: { status: 200, ok: true, headers: {}, text: 'ok' } } as never
  })
  on('process.spawn', async function* () {
    yield said({ ready: true, port: 4711, token: 'k'.repeat(24) })
    yield said({ viewers: 1 })
    while (!isOver) {
      if (queue.length > 0) yield said({ act: queue.shift() })
      else await new Promise(done => setTimeout(done, 2))
    }

    return { value: { code: 0, signal: null } }
  } as never)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'braidway', args: '' } as never)
  await until(() => nodes().length === 4)
  expect(nodes().map(node => node.from)).toEqual([null, null, null, null])

  // The newest prompt is the road's own words, sent from now with where it was offered.
  const link = { from: 'u1', kind: 'challenge', lead: 'The road from the start', text: 'follow up' }
  queue.push({ type: 'send', text: 'follow up', link })
  await until(() => sent.length === 1)
  expect(sent).toEqual(['follow up'])
  await $.turn.start({ turnId: 'T', text: 'follow up' } as never)
  await $.turn.complete({ turnId: 'T', answer: 'ok', reason: 'done' } as never)
  await until(() => nodes()[3]?.from)
  expect(nodes().map(node => node.from)).toEqual([null, null, null, link])

  // A link that names no turn of this conversation is not kept; nor is one for words never sent.
  queue.push({ type: 'send', text: 'something else entirely', link: { from: 'nowhere', kind: 'deeper', lead: '', text: '' } })
  await until(() => sent.length === 2)
  await $.turn.start({ turnId: 'U', text: 'something else entirely' } as never)
  await $.turn.complete({ turnId: 'U', answer: 'ok', reason: 'done' } as never)
  await new Promise(done => setTimeout(done, 30))
  expect(nodes().filter(node => node.from).length).toBe(1)
  isOver = true
})

test('steering reaches Claude; a starred road is kept; roads that draw on the notes are marked; coming back is welcomed', async ($, on) => {
  // The same conversation, last moved long ago.
  const old = FILE.replace('"uuid":"u4"', '"timestamp":"2026-01-01T00:00:00Z","uuid":"u4"')
  const seen = world(on, { file: old })
  type Road = { text: string; isHeld?: boolean; isPersonal?: boolean }
  const pushed: { type: string; text?: string; away?: number; goal?: string; title?: string; nodes?: { isHead: boolean; roads: Road[] }[] }[] = []
  const queue: unknown[] = []
  let isOver = false
  const said = (value: unknown) => ({ stream: 'stdout' as const, text: `${JSON.stringify(value)}\n` })
  const until = async (found: () => unknown) => {
    for (let turn = 0; turn < 500 && !found(); turn++) await new Promise(done => setTimeout(done, 2))
  }
  const roads = () => pushed.filter(one => one.type === 'state').at(-1)?.nodes?.find(node => node.isHead)?.roads ?? []
  const heard: (readonly string[] | undefined)[] = []
  on('clock.sleep', () => ({ value: undefined }) as never)
  on('clock.after', () => ({ value: undefined }) as never)
  on('store.get', () => ({ value: undefined }) as never)
  on('store.set', () => ({ value: undefined }) as never)
  on('store.keys', () => ({ value: [] }) as never)
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }) as never)
  on('prompt.submit', (_, e) => {
    heard.push(e.context)

    return { text: e.text } as never
  })
  on('http.fetch', (_, e) => {
    pushed.push(JSON.parse(String(e.init?.body)))

    return { value: { status: 200, ok: true, headers: {}, text: 'ok' } } as never
  })
  on('process.spawn', async function* () {
    yield said({ ready: true, port: 4711, token: 'k'.repeat(24) })
    yield said({ viewers: 1 })
    while (!isOver) {
      if (queue.length > 0) yield said({ act: queue.shift() })
      else await new Promise(done => setTimeout(done, 2))
    }

    return { value: { code: 0, signal: null } }
  } as never)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'braidway', args: '' } as never)
  await until(() => roads().length === 3 && pushed.some(one => one.type === 'recap'))

  // Back after a long while: a recap of where things stood, written from the conversation's course.
  const recap = pushed.find(one => one.type === 'recap')
  expect(recap?.text).toBe('You were choosing a library and had picked Vue.')
  expect(recap?.away).toBeGreaterThan(24 * 3600_000)
  expect(seen.asked.find(one => one.includes('{"recap"'))).toMatch(/PERSON: follow up[\s\S]*coming back to this conversation after time away/)

  // The notes here are the kit's one file, which names React and Vue; the person's
  // prompts name neither, so a road that says one is marked as drawing on the notes.
  expect(roads().map(road => [road.text, road.isPersonal === true])).toEqual([
    ['Go deeper on Vue', true],
    ['Switch back to React', true],
    ['Ship it as is', false],
  ])

  // A starred road is kept, and let go again.
  queue.push({ type: 'hold', id: 'u4', text: 'Ship it as is', on: true })
  await until(() => roads()[2]?.isHeld)
  expect(roads().map(road => road.isHeld === true)).toEqual([false, false, true])
  queue.push({ type: 'hold', id: 'u4', text: 'Ship it as is', on: false })
  await until(() => !roads()[2]?.isHeld)
  expect(roads().some(road => road.isHeld)).toBe(false)

  // Nothing set to steer toward: a prompt goes to Claude as it was typed.
  await $.prompt.submit({ text: 'plain' } as never)
  expect(heard.at(-1)).toBeUndefined()
  // Once set, Claude reads it beside every prompt, and the chart is asked whether the conversation has drifted.
  queue.push({ type: 'goal', text: 'a green Tetris clone' })
  await until(() => pushed.filter(one => one.type === 'state').at(-1)?.goal === 'a green Tetris clone')
  await $.prompt.submit({ text: 'lets build a cool new game' } as never)
  expect(heard.at(-1)?.length).toBe(1)
  expect(heard.at(-1)?.[0]).toMatch(/steer toward:\n<<<\na green Tetris clone\n>>>\nWork toward it\./)
  expect(seen.asked.findLast(one => one.includes('a green Tetris clone'))).toMatch(/Also give "drift" beside "here"/)
  isOver = true
})

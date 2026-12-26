import { sample, start } from './harness.mjs'

const out = process.argv[2] ?? '.'
const page = await start()
const failures = []
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : `  → ${detail}`}`)
  if (!ok) failures.push(name)
}
const lastAct = type => page.acts.findLast(act => act.type === type)
const count = selector => page.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`)
const text = selector => page.evaluate(`(document.querySelector(${JSON.stringify(selector)}) || {}).textContent || ''`)
const transform = () => page.evaluate(`document.getElementById('world').getAttribute('transform')`)

try {
  const state = sample()
  await page.push(state)
  await page.open('&still')
  const head = state.nodes.find(node => node.isHead)

  // ── it draws
  check('every turn is drawn', (await count('#lNodes g.node')) === state.nodes.length, String(await count('#lNodes g.node')))
  check('the five open roads are chips', (await count('#lFuts g.chip')) === 5)
  check('the page told the bridge it is watching', page.lines.some(line => line.viewers === 1))
  check('the reader opened the newest turn', (await text('#card h2')) === `Turn ${head.id}`, await text('#card h2'))
  check('and asked for its reply', lastAct('read')?.id === head.id)

  // ── a reply arrives and is drawn as text
  await page.push({ type: 'reply', id: head.id, parts: [{ tools: ['Bash', 'Bash'] }, { text: '## Heading\n\nSome **bold** and `code`.\n\n- one\n- two\n\n```\nfenced\n```' }] })
  await page.sleep(200)
  check('the reply is drawn with a heading, a list and a code block', (await count('#reply h4')) === 1 && (await count('#reply li')) === 2 && (await count('#reply pre')) === 1 && (await count('#reply strong')) === 1)
  check('with the tools it used', (await text('#reply .steps')).includes('Bash ×2'))

  // ── a past turn's card (fitted first, so the older turns are on screen)
  await page.click('#bFit')
  await page.sleep(700)
  await page.click('g.node[data-key="n:t3"] .dot')
  check('clicking a turn opens its card', (await text('#card h2')) === 'Turn t3', await text('#card h2'))
  check('and reads its reply', lastAct('read')?.id === 't3')

  // ── a road off the newest turn: to the prompt box, then sent
  await page.click(`g.chip[data-key="f:${head.id}:1"] .pill`)
  check('clicking a road puts it in the message box', (await page.evaluate(`document.getElementById('draft').value`)) === `Take the challenge road from ${head.id}`)
  check('nothing is sent by picking a road', !lastAct('send') && !lastAct('fill'))
  await page.click('#bFill')
  check('“To prompt box” fills, and does not send', lastAct('fill')?.text === `Take the challenge road from ${head.id}` && !lastAct('send'))
  await page.click(`g.chip[data-key="f:${head.id}:4"] .pill`)
  await page.click('#bSend')
  check('“Send” sends the road', lastAct('send')?.text === `Take the wildcard road from ${head.id}`)

  // ── typing one's own
  await page.click('#draft')
  await page.type('my own road')
  await page.key('Enter', { modifiers: 4, windowsVirtualKeyCode: 13 })
  check('⌘↵ sends what was typed', lastAct('send')?.text === 'my own road', JSON.stringify(lastAct('send')))

  // ── a road not taken at an earlier turn: rewinds
  // A turn's roads not taken are folded to a count until the turn is pointed at.
  check('old roads are folded to a count', (await count('g.node[data-key="n:t3"] .stubg')) === 0 && (await text('g.node[data-key="n:t3"] .more text')) === '2')
  await page.hover('g.node[data-key="n:t3"] .dot')
  check('and unfurl when the turn is pointed at', (await count('g.node[data-key="n:t3"] .stubg')) === 2)
  await page.click('g.node[data-key="n:t3"] .stubhit')
  check('a road not taken arms a rewind', (await text('#bSend')) === 'Rewind & send' && (await text('#fromBadge')).includes('a road from turn'), await text('#fromBadge'))
  await page.click('#bSend')
  check('and sends it from that turn', lastAct('take')?.id === 't3' && lastAct('take')?.send === true && lastAct('take')?.text === 'Take the deeper road from t3', JSON.stringify(lastAct('take')))

  // ── asking a turn differently
  await page.click('g.node[data-key="n:t5"] .dot')
  await page.click('#card button', 'Ask this differently')
  check('“Ask this differently” loads the prompt to edit', (await page.evaluate(`document.getElementById('draft').value`)) === 'Prompt of t5, in full.')
  await page.click('#bFill')
  check('and branches before that turn', lastAct('branch')?.id === 't5' && lastAct('branch')?.send === false, JSON.stringify(lastAct('branch')))
  await page.click('g.node[data-key="n:t5"] .dot')
  check('a turn with roads charted offers no more charting', !(await text('#card')).includes('Chart roads here') && !(await text('#card')).includes('What else was possible'))
  await page.click('g.node[data-key="n:t1"] .dot')
  await page.click('#card button', 'Chart roads here')
  check('a turn with none offers to chart them', lastAct('chart')?.id === 't1')

  // ── looking further, full context, the race
  await page.click('#bNow')
  await page.sleep(700)
  await page.click(`g.chip[data-key="f:${head.id}:0"] .twigg text`)
  check('a road’s teasers look further down it', JSON.stringify(lastAct('look')?.path) === '[0]' && lastAct('look')?.id === head.id)
  await page.click('g[data-key="deepbtn"] rect')
  check('“Chart with full context” asks for it', !!lastAct('deep'))
  await page.click(`g.chip[data-key="f:${head.id}:0"] .flag circle`)
  await page.click(`g.chip[data-key="f:${head.id}:2"] .flag circle`)
  check('ticking roads picks them', (await count('g.chip.picked')) === 2)
  check('ticking does not send or fill', page.acts.filter(act => act.type === 'send').length === 2)
  await page.click('g[data-key="racebtn"] rect')
  check('the race button races the picked', JSON.stringify(lastAct('race')?.picks) === '[0,2]' && lastAct('race')?.id === head.id, JSON.stringify(lastAct('race')))

  // ── previews come back: the comparison opens
  const raced = sample()
  raced.charting = `race:${head.id}:0,2`
  await page.push(raced)
  await page.sleep(300)
  check('raced roads pulse while racing', (await count('g.chip.racing')) === 2)
  const done = sample()
  done.nodes.find(node => node.isHead).roads[0].preview = { text: 'It goes **here**.', lands: 'lands in a good place' }
  done.nodes.find(node => node.isHead).roads[2].preview = { text: 'It goes there.', lands: 'lands elsewhere' }
  await page.push(done)
  await page.sleep(700)
  check('the comparison opens with a column a raced road', (await count('#race.open .col')) === 2)
  await page.shot(`${out}/smoke-race.png`)
  await page.click('#race .col button', 'Take this road')
  check('“Take this road” sends it', lastAct('send')?.text === `Take the deeper road from ${head.id}` && (await count('#race.open')) === 0)

  // ── moving about
  await page.key('Escape')
  const before = await transform()
  await page.drag(400, 600, 250, 520)
  const dragged = await transform()
  check('dragging pans', dragged !== before)
  await page.click('#bIn')
  check('+ zooms in', (await transform()) !== dragged)
  const zoomed = await transform()
  await page.wheel(700, 500, -240)
  check('the wheel zooms', (await transform()) !== zoomed)
  await page.click('#bFit')
  await page.sleep(700)
  const fitted = await page.evaluate(`(() => { const nodes = [...document.querySelectorAll('#lNodes g.node')].map(n => n.getBoundingClientRect()); return nodes.every(r => r.x > -5 && r.x < innerWidth + 5 && r.y > 50 && r.y < innerHeight + 5) })()`)
  check('“Fit” brings every turn into view', fitted)
  await page.shot(`${out}/smoke-fit.png`)
  await page.click('#bNow')
  await page.sleep(700)

  // ── search
  await page.key('/', { text: '/' })
  await page.type('t3')
  check('search marks what matches', (await count('g.node.hit')) === 1 && (await page.evaluate(`document.getElementById('world').classList.contains('searching')`)))
  await page.key('Enter', { windowsVirtualKeyCode: 13 })
  await page.key('Escape')
  check('Esc clears the search', (await count('g.node.hit')) === 0)

  // ── keys
  await page.evaluate(`document.activeElement.blur()`)
  await page.key('Escape')
  await page.key('ArrowLeft', { windowsVirtualKeyCode: 37 })
  await page.key('ArrowLeft', { windowsVirtualKeyCode: 37 })
  check('arrow keys walk the turns', ['Turn t6', 'Turn t7'].includes(await text('#card h2')), await text('#card h2'))

  // ── replay
  await page.key('Escape')
  await page.click('#bPlay')
  await page.sleep(900)
  check('replay starts from the first turns', (await text('#tLabel')).startsWith('replaying'), await text('#tLabel'))
  const shown = await page.evaluate(`[...document.querySelectorAll('#lNodes g.node')].filter(n => n.style.display !== 'none').length`)
  check('and hides the turns still to come', shown < state.nodes.length, String(shown))
  await page.click('#bPlay')
  check('stopping returns to now', (await text('#tLabel')).startsWith('live'))

  // ── the conversation moves on
  const more = sample({ turns: 9, busy: true })
  await page.push(more)
  await page.sleep(800)
  check('a new turn appears', (await count('#lNodes g.node')) === more.nodes.length)
  check('and shows Claude working', (await count('g.nowdot.busy')) === 1)
  await page.push({ type: 'tick', tool: 'Bash' })
  await page.sleep(150)
  check('a tool call counts', (await text('g.nowdot .working')).includes('1 tool call'), await text('g.nowdot .working'))

  check('no errors on the page', page.errors.length === 0, page.errors.join(' | '))
  await page.shot(`${out}/smoke-end.png`)
} catch (error) {
  check('the run finished', false, String(error.stack ?? error))
  try { await page.shot(`${out}/smoke-crash.png`) } catch { /* no page */ }
  if (page.errors.length) console.log('page errors:', page.errors.join(' | '))
} finally {
  await page.stop()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nall passed')
process.exit(failures.length ? 1 : 0)

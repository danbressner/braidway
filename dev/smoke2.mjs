// The second pass: chapters, the goal, pins, roads explored and left, branches
// side by side, the sessions, the cost, a copy to share, a race for real.
import { writeFileSync } from 'node:fs'
import { sample, start } from './harness.mjs'

const out = process.argv[2] ?? '.'
const page = await start({ port: 47902, debugPort: 9378 })
const failures = []
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : `  → ${detail}`}`)
  if (!ok) failures.push(name)
}
const lastAct = type => page.acts.findLast(act => act.type === type)
const count = selector => page.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`)
const text = selector => page.evaluate(`(document.querySelector(${JSON.stringify(selector)}) || {}).textContent || ''`)
const shownNodes = () => page.evaluate(`[...document.querySelectorAll('#lNodes g.node')].filter(n => n.style.display !== 'none').length`)

try {
  // ── a long session folds into chapters
  const long = sample({ turns: 30 })
  await page.push(long)
  await page.open('&still')
  const all = long.nodes.length
  check('a long session folds plain stretches into chapters', (await count('g.node.cap')) >= 1 && (await shownNodes()) < all, `${await count('g.node.cap')} chapters, ${await shownNodes()} of ${all} drawn`)
  check('the newest turns stay unfolded', (await count('g.node[data-key="n:t29"]')) === 1 && (await count('g.node[data-key="n:t24"]')) === 1)
  await page.click('#bFit'); await page.sleep(700)
  await page.shot(`${out}/smoke2-folded.png`)
  const before = await shownNodes()
  await page.click('g.node.cap .capbox')
  await page.sleep(700)
  check('clicking a chapter unfolds it', (await shownNodes()) > before, `${before} → ${await shownNodes()}`)
  await page.click('#bFold'); await page.sleep(700)
  check('“Fold: off” draws every turn', (await count('g.node.cap')) === 0 && (await shownNodes()) === all, String(await shownNodes()))
  await page.click('#bFold'); await page.sleep(700)
  check('“Fold: on” folds them again', (await count('g.node.cap')) >= 1)
  await page.key('/', { text: '/' }); await page.type('Turn t9'); await page.sleep(500)
  check('a search unfolds what it finds', (await count('g.node.hit[data-key="n:t9"]')) === 1)
  await page.key('Escape'); await page.evaluate(`document.activeElement.blur()`)

  // ── the rest on a shorter session with more on it
  const state = sample()
  const head = state.nodes.find(node => node.isHead)
  state.isGit = true
  state.nodes.find(node => node.id === 't3').roads[0].kids = [
    { kind: 'sideways', lead: 'looked further', text: 'A road looked at beyond t3', why: '', then: [] },
    { kind: 'wildcard', lead: 'and another', text: 'Another road looked at beyond t3', why: '', then: [], preview: { text: 'Drafted.', lands: 'lands somewhere odd' } },
  ]
  await page.push(state)
  await page.sleep(800)
  await page.key('Escape')
  await page.click('#bFit'); await page.sleep(700)

  check('the cost of the map’s own calls is shown', (await text('#stats .cost')).includes('5 calls'), await text('#stats .cost'))

  // ── roads explored and left stay on the map
  check('a road that was looked down stays drawn, with what was found beyond it', (await count('g.node[data-key="n:t3"] .stubg')) === 3 && (await text('g.node[data-key="n:t3"] .more text')) === '1', String(await count('g.node[data-key="n:t3"] .stubg')))
  await page.hover('g.node[data-key="n:t3"] .dot')
  check('and the rest unfurl beside it when the turn is pointed at', (await count('g.node[data-key="n:t3"] .stubg')) === 4, String(await count('g.node[data-key="n:t3"] .stubg')))
  await page.click('g.node[data-key="n:t3"] .dot')
  check('and listed under it in the card', (await count('#card .road.sub')) === 2 && (await text('#card')).includes('lands somewhere odd'))

  // ── a pin and a note
  await page.click('#card .star')
  check('pinning a turn tells Claude Code', lastAct('pin')?.id === 't3' && lastAct('pin')?.on === true)
  check('and marks it on the map', (await count('g.node[data-key="n:t3"] .pinmark')) === 1 && (await text('#bPins')) === '★ 1')
  await page.click('#card textarea.note')
  await page.type('where it went wrong')
  await page.evaluate(`document.querySelector('#card textarea.note').dispatchEvent(new Event('change'))`)
  await page.sleep(200)
  check('a note on the pin is kept', lastAct('pin')?.note === 'where it went wrong', JSON.stringify(lastAct('pin')))
  await page.evaluate(`document.activeElement.blur()`)

  // ── branches side by side
  await page.click('g.node[data-key="n:t2"] .dot')
  await page.click('#card button', 'Compare its')
  check('a fork’s branches open side by side', (await count('#race.open .col')) === 2, String(await count('#race.open .col')))
  check('each column runs from the fork to its branch’s end', (await count('#race .col:first-child .turn')) === 2 && (await text('#race h2')).includes('turn 3'), `${await count('#race .col:first-child .turn')} turns; ${await text('#race h2')}`)
  check('and asks for the replies it lacks', page.acts.some(act => act.type === 'read' && act.id === 'a1'))
  await page.push({ type: 'reply', id: 'a1', parts: [{ text: 'What a1 **said**.' }] })
  await page.sleep(300)
  check('a reply that arrives is drawn in its column', (await text('#race .col:first-child')).includes('What a1 said.'))
  await page.shot(`${out}/smoke2-compare.png`)
  await page.key('Escape')
  await page.click('g.node[data-key="n:t5"] .dot')
  await page.click('#card button', 'Compare with')
  await page.click('g.node[data-key="n:b0"] .dot')
  check('any two turns compare', (await count('#race.open .col')) === 2 && (await text('#race')).includes('left behind'))
  await page.key('Escape')

  // ── the goal
  await page.click('#bGoal')
  await page.type('ship it this week')
  await page.click('#pop button', 'Save')
  check('setting a goal tells Claude Code', lastAct('goal')?.text === 'ship it this week', JSON.stringify(lastAct('goal')))
  check('and shows it', (await text('#bGoal')).includes('ship it this week'))

  // ── turning a road down
  await page.click('#bNow'); await page.sleep(700)
  await page.click(`g.chip[data-key="f:${head.id}:3"] .nope circle`)
  check('× turns a road down', lastAct('dismiss')?.id === head.id && JSON.stringify(lastAct('dismiss')?.path) === '[3]', JSON.stringify(lastAct('dismiss')))

  // ── a race for real
  await page.click(`g.chip[data-key="f:${head.id}:0"] .flag circle`)
  await page.click(`g.chip[data-key="f:${head.id}:1"] .flag circle`)
  check('in a git folder a real race is offered', (await count('g[data-key="racereal"]')) === 1)
  await page.click('g[data-key="racereal"] rect')
  check('and asks for agents', lastAct('race')?.real === true && JSON.stringify(lastAct('race')?.picks) === '[0,1]', JSON.stringify(lastAct('race')))
  const running = structuredClone(state)
  running.nodes.find(node => node.isHead).roads[0].preview = { text: '', lands: 'An agent is working down this road…', isReal: true, isRunning: true }
  await page.push(running); await page.sleep(500)
  check('a road an agent is on pulses', (await count('g.chip.racing')) === 1)
  running.nodes.find(node => node.isHead).roads[0].preview = { text: 'Did the work in `../wt-1` on branch `race-1`.', lands: 'the export works', isReal: true }
  await page.push(running); await page.sleep(500)
  await page.click('g[data-key="racesee"] rect')
  check('its report is marked as real work', (await text('#race .badge')).includes('real') && (await text('#race .col button')).includes('Bring this work in'))
  await page.click('#race .col button', 'Bring this work in')
  check('“Bring this work in” drafts the ask and sends nothing', (await page.evaluate(`document.getElementById('draft').value`)).includes('Bring in the work') && !lastAct('send'))
  await page.key('Escape')

  // ── the sessions
  await page.evaluate(`document.activeElement.blur()`)
  await page.click('#bSess')
  check('“Sessions” asks for the list', !!lastAct('sessions'))
  await page.push({ type: 'sessions', own: 'two', viewing: 'two', list: [
    { id: 'two', title: 'The rewound one', turns: 6, at: Date.now() - 60000, from: 'one', first: 'hello' },
    { id: 'one', title: 'The first one', turns: 4, at: Date.now() - 3600000, from: '', first: 'hello' },
    { id: 'three', title: 'Something else', turns: 12, at: Date.now() - 86400000, from: '', first: 'other' },
  ] })
  await page.sleep(300)
  const rows = await page.evaluate(`[...document.querySelectorAll('#race .srow .t')].map(one => one.textContent)`)
  check('sessions are listed, a branch under what it came from', JSON.stringify(rows) === JSON.stringify(['The first one', 'The rewound one', 'Something else']), JSON.stringify(rows))
  await page.shot(`${out}/smoke2-sessions.png`)
  await page.click('#race .srow', 'Something else')
  check('clicking one opens it on the map', lastAct('open')?.id === 'three')

  // ── a copy to share
  await page.click('#bShare')
  await page.click('#pop button', 'with Claude')
  check('a copy with replies asks for them all', !!lastAct('export'))
  await page.push({ type: 'export', replies: { t1: [{ text: 'The reply to t1, kept in the copy.' }] } })
  await page.sleep(600)
  const copy = await page.evaluate('lastCopy')
  check('the copy is one page holding the map and the replies', copy.includes('id="static"') && copy.includes('The reply to t1, kept in the copy.') && copy.includes('Prompt of t4'), `${copy.length} chars`)
  check('no errors on the live page', page.errors.length === 0, page.errors.join(' | '))

  // ── the copy, opened as a file with no bridge
  writeFileSync(`${out}/smoke2-copy.html`, copy)
  page.errors.length = 0
  // The live page's last heartbeat may still be landing: it is not the copy's.
  await page.sleep(300)
  const said = () => page.acts.filter(act => act.type !== 'seen').length
  const acts = said()
  await page.goto(`file://${out}/smoke2-copy.html`)
  check('the saved copy draws the map by itself', (await count('#lNodes g.node')) === state.nodes.length && (await page.evaluate(`document.body.classList.contains('shared')`)), String(await count('#lNodes g.node')))
  check('it is read-only', (await page.evaluate(`getComputedStyle(document.getElementById('composer')).display`)) === 'none' && (await text('#banner')).includes('read-only'))
  await page.click('#bFit'); await page.sleep(700)
  await page.click('g.node[data-key="n:t1"] .dot')
  check('and still shows what Claude said', (await text('#reply')).includes('The reply to t1, kept in the copy.'), await text('#reply'))
  check('it sends nothing', said() === acts, JSON.stringify(page.acts.slice(-2)))
  check('no errors in the copy', page.errors.length === 0, page.errors.join(' | '))
  await page.shot(`${out}/smoke2-copy.png`)
} catch (error) {
  check('the run finished', false, String(error.stack ?? error))
  try { await page.shot(`${out}/smoke2-crash.png`) } catch { /* no page */ }
  if (page.errors.length) console.log('page errors:', page.errors.join(' | '))
} finally {
  await page.stop()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nall passed')
process.exit(failures.length ? 1 : 0)

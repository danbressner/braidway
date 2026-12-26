// The seventh pass: a chip that says its question, roads taken by number, the
// Later shelf, steering, the check before a copy is saved, and the welcome back.
import { sample, start } from './harness.mjs'

const out = process.argv[2] ?? '.'
const page = await start({ port: 47940, debugPort: 9395 })
const failures = []
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : `  → ${detail}`}`)
  if (!ok) failures.push(name)
}
const lastAct = type => page.acts.findLast(act => act.type === type)
const count = selector => page.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`)
const text = selector => page.evaluate(`(document.querySelector(${JSON.stringify(selector)}) || {}).textContent || ''`)
const draft = () => page.evaluate(`document.getElementById('draft').value`)
const sends = () => page.acts.filter(act => act.type === 'send').length

try {
  const state = sample()
  const head = state.nodes.find(node => node.isHead)
  head.roads[1].text = 'Is the thing we just built really the right shape, or should it be split into two smaller pieces that each do one job well?'
  state.nodes.find(node => node.id === 't3').roads[1].isHeld = true
  state.nodes.find(node => node.id === 't5').from = { from: 't2', kind: 'challenge', lead: 'challenge from t2', text: 'Take the challenge road from t2' }
  state.nodes.find(node => node.id === 't4').roads[0].isPersonal = true
  head.roads[4].isPersonal = true
  head.roads[4].text = 'Could it draft the plan for my secret project?'
  await page.push(state)
  await page.open('&still')
  await page.key('Escape')

  // ── a chip says the message itself
  const chip = `g.chip[data-key="f:${head.id}:0"]`
  check('a road’s chip says the message you would send, under its name', (await text(`${chip} .lead`)) === `DEEPER FROM ${head.id.toUpperCase()}` && (await text(`${chip} .name`)) === `Take the deeper road from ${head.id}`)
  const long = await page.evaluate(`(() => { const chip = document.querySelector('g.chip[data-key="f:${head.id}:1"]'); const pill = chip.querySelector('.pill').getBoundingClientRect(); const lines = [...chip.querySelectorAll('.name')]; return { n: lines.length, fits: lines.every(line => line.getBoundingClientRect().right <= pill.right - 4), last: lines.at(-1).textContent } })()`)
  check('a long message wraps to two lines and stays inside its chip', long.n === 2 && long.fits && long.last.endsWith('…'), JSON.stringify(long))
  check('each road shows the number that takes it', (await text(`${chip} .num`)) === '1' && (await text(`g.chip[data-key="f:${head.id}:4"] .num`)) === '5')
  await page.shot(`${out}/smoke7-chips.png`)

  // ── roads by number, sent with Enter
  await page.key('3', { text: '3' })
  check('a number loads that road', (await draft()) === `Take the sideways road from ${head.id}`)
  await page.key('Enter', { modifiers: 8, windowsVirtualKeyCode: 13 })
  check('Shift+Enter does not send', sends() === 0)
  await page.evaluate(`document.getElementById('draft').value = 'Take the sideways road from ${head.id}'`)
  await page.key('Enter', { windowsVirtualKeyCode: 13 })
  check('Enter sends it', lastAct('send')?.text === `Take the sideways road from ${head.id}`, JSON.stringify(lastAct('send')))

  // ── the Later shelf
  const shelf = await page.evaluate(`[...document.querySelectorAll('#lFuts g.shelf')].map(row => ({ words: row.querySelector('.name').textContent, from: row.querySelector('.from').textContent, held: row.classList.contains('held') }))`)
  check('roads passed over in the last turns stay within reach', shelf.some(one => one.from === 'turn 10' && !one.held) && shelf.length >= 3, JSON.stringify(shelf))
  check('a starred road from further back is there too, marked as kept', shelf.some(one => one.from === 'turn 6' && one.held && one.words === 'Take the challenge road from t3'), JSON.stringify(shelf))
  check('a road already picked up later is not offered again', !shelf.some(one => one.words === 'Take the challenge road from t2'))
  check('a starred road stays drawn on its turn', (await count('g.node[data-key="n:t3"] .stubg')) === 1)
  await page.click('#lFuts g.shelf.held .pill')
  check('a road on the shelf loads to send from now or by rewinding', (await draft()) === 'Take the challenge road from t3' && (await text('#bSend')) === 'Rewind & send')
  await page.key('Enter', { windowsVirtualKeyCode: 13 })
  check('Enter alone never rewinds', !lastAct('take') && sends() === 1)
  await page.click('#bFromNow')
  check('“Send from now” sends it with where it came from', lastAct('send')?.link?.from === 't3' && lastAct('send')?.text === 'Take the challenge road from t3')
  await page.click(`${chip} .star circle`)
  check('starring a road ahead asks Claude Code to keep it', JSON.stringify(lastAct('hold')) === JSON.stringify({ type: 'hold', id: head.id, text: `Take the deeper road from ${head.id}`, on: true }), JSON.stringify(lastAct('hold')))
  check('and marks it at once', (await count(`${chip}.held`)) === 1)
  await page.click('#lFuts g.shelf.held .star circle')
  check('unstarring a road on the shelf lets it go', lastAct('hold')?.on === false && lastAct('hold')?.id === 't3')
  await page.shot(`${out}/smoke7-shelf.png`)

  // ── the key counts a road picked up later as that kind of road
  check('a road picked up later counts as a road taken, not as your own', (await text('#legend')).includes('Challenge it1'), await text('#legend'))

  // ── steering
  check('the goal is named for what it does', (await text('#bGoal')) === '◎ Steer toward…')
  const steered = structuredClone(state); steered.goal = 'a green Tetris clone'
  await page.push(steered); await page.sleep(500)
  check('a set goal shows as what the session is steering toward', (await text('#bGoal')) === '◎ Steering toward: a green Tetris clone')
  steered.drift = 'building a racing game instead'
  await page.push(steered); await page.sleep(500)
  check('and says when the conversation has drifted from it', (await text('#bGoal')).startsWith('⚠ Drifting from') && (await page.evaluate(`document.getElementById('bGoal').title`)).includes('building a racing game instead'))
  await page.click('#bGoal')
  check('setting it says Claude is told too', (await text('#pop')).includes('Claude is told this with every message'))
  await page.key('Escape')
  await page.evaluate(`closePop()`)

  // ── the check before a copy is saved
  await page.click('#bShare')
  await page.click('#pop button', 'the map and your prompts')
  check('saving a copy names the roads that draw on personal notes', (await text('#pop')).includes('2 suggested roads draw on your personal notes') && (await text('#pop')).includes('secret project'), await text('#pop'))
  await page.click('#pop button', 'Save without those roads')
  await page.sleep(500)
  let copy = await page.evaluate('lastCopy')
  check('“Save without those roads” leaves them out, and keeps the rest', !copy.includes('secret project') && !copy.includes('Take the deeper road from t4') && copy.includes(`Take the deeper road from ${head.id}`))
  await page.click('#bShare')
  await page.click('#pop button', 'the map and your prompts')
  await page.click('#pop button', 'Save them too')
  await page.sleep(500)
  copy = await page.evaluate('lastCopy')
  check('“Save them too” keeps them', copy.includes('secret project'))

  // ── welcome back
  await page.push({ type: 'recap', text: 'You were choosing between two layouts and had settled on lanes. The tests were still failing.', away: 5 * 3600000 })
  await page.sleep(400)
  check('coming back opens with where things stood', (await text('#race h2')) === 'Welcome back' && (await text('#race')).includes('5 hours') && (await text('#race')).includes('settled on lanes'))
  check('and the roads left open', (await count('#race .openroads button')) >= 6, String(await count('#race .openroads button')))
  await page.shot(`${out}/smoke7-welcome.png`)
  await page.click('#race .openroads button', `Take the zoom-out road`)
  check('picking one loads it', (await count('#race.open')) === 0 && (await draft()).startsWith('Take the zoom-out road'), await draft())

  check('no errors on the page', page.errors.length === 0, page.errors.join(' | '))
} catch (error) {
  check('the run finished', false, String(error.stack ?? error))
  try { await page.shot(`${out}/smoke7-crash.png`) } catch { /* no page */ }
  if (page.errors.length) console.log('page errors:', page.errors.join(' | '))
} finally {
  await page.stop()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nall passed')
process.exit(failures.length ? 1 : 0)

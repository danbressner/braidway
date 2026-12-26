// The sixth pass: a road from an earlier turn sent from now, without a rewind,
// and the arcs that show where a turn's message was picked up from.
import { sample, start } from './harness.mjs'

const out = process.argv[2] ?? '.'
const page = await start({ port: 47930, debugPort: 9390 })
const failures = []
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : `  → ${detail}`}`)
  if (!ok) failures.push(name)
}
const lastAct = type => page.acts.findLast(act => act.type === type)
const count = selector => page.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`)
const text = selector => page.evaluate(`(document.querySelector(${JSON.stringify(selector)}) || {}).textContent || ''`)
const shown = selector => page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return !!el && getComputedStyle(el).display !== 'none' })()`)

try {
  const state = sample()
  await page.push(state)
  await page.open('&still')
  await page.key('Escape')
  await page.click('#bFit'); await page.sleep(700)
  check('no arcs where nothing was picked up', (await count('g.echog')) === 0)

  // ── a road from an earlier turn: three ways to send it
  await page.hover('g.node[data-key="n:t3"] .dot')
  await page.click('g.node[data-key="n:t3"] .stubhit')
  check('a road from an earlier turn offers to send it from now', (await shown('#bFromNow')) && (await text('#bSend')) === 'Rewind & send')
  check('and says a rewind leaves the files alone', (await text('#fromWhy')).includes('your files do not change'), await text('#fromWhy'))
  await page.click('#bFromNow')
  const sent = lastAct('send')
  check('“Send from now” sends it without rewinding', sent?.text === 'Take the deeper road from t3' && !lastAct('take'), JSON.stringify(sent))
  check('and says where it was picked up from', JSON.stringify(sent?.link) === JSON.stringify({ from: 't3', kind: 'deeper', lead: 'deeper from t3', text: 'Take the deeper road from t3' }), JSON.stringify(sent?.link))
  check('a road off the newest turn has no such choice', !(await shown('#bFromNow')))

  // ── the conversation moves on: the new turn is linked to where its message came from
  const next = sample({ turns: 9 })
  next.nodes.at(-1).from = { from: 't3', kind: 'deeper', lead: 'deeper from t3', text: 'Take the deeper road from t3' }
  next.nodes.find(node => node.id === 't6').from = { from: 'a1', kind: 'merge', lead: 'Turn a1', text: '' }
  await page.push(next)
  await page.sleep(800)
  await page.key('Escape')
  await page.click('#bFit'); await page.sleep(800)
  check('an arc runs from the earlier turn to the one that picked its road up', (await count('g.echog[data-key="x:t8"]')) === 1)
  check('and one from the branch brought in to the turn that brought it in', (await count('g.echog[data-key="x:t6"]')) === 1)
  const ends = await page.evaluate(`(() => {
    const mid = key => { const r = document.querySelector('g.node[data-key="' + key + '"] .dot').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] }
    const arc = document.querySelector('g.echog[data-key="x:t8"] .echo'), n = arc.getTotalLength()
    const at = len => { const p = arc.getPointAtLength(len).matrixTransform(arc.getScreenCTM()); return [p.x, p.y] }
    const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 3
    return [near(at(0), mid('n:t3')), near(at(n), mid('n:t8')), at(n / 2)[1] < Math.min(mid('n:t3')[1], mid('n:t8')[1])]
  })()`)
  check('the arc starts at the one, ends at the other, and passes over the path', ends.every(Boolean), JSON.stringify(ends))
  check('the road picked up is marked as taken where it was offered', (await count('g.node[data-key="n:t3"] .stubg.taken')) === 1 && (await count('g.node[data-key="n:t4"] .stubg.taken')) === 0)
  check('the turn that picked it up wears a ring', (await count('g.node[data-key="n:t8"] .ring')) === 1)
  await page.shot(`${out}/smoke6-arcs.png`)

  // ── the arc leads back to where the idea came from
  const arc = await page.evaluate(`(() => { const path = document.querySelector('g.echog[data-key="x:t8"] .echo'); const p = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM()); return { x: p.x, y: p.y } })()`)
  await page.clickAt(arc.x, arc.y)
  check('clicking an arc opens the turn it came from', (await text('#card h2')) === 'Turn t3', await text('#card h2'))
  await page.key('Escape')
  await page.click('#bFit'); await page.sleep(800)
  await page.click('g.node[data-key="n:t8"] .dot')
  check('a turn’s card says where its message was picked up from', (await text('#card .kicker')).includes('picked up from turn 6'), await text('#card .kicker'))
  await page.click('#card .kicker button', 'picked up from')
  check('and goes there', (await text('#card h2')) === 'Turn t3')

  // ── a branch brought in is sent with its link
  await page.key('Escape')
  await page.click('g.node[data-key="n:t2"] .dot')
  await page.click('#card button', 'Compare its')
  await page.click('#race button', 'Bring this branch into where I am')
  await page.click('#bSend')
  check('a branch brought in is sent from now, with where it came from', lastAct('send')?.link?.kind === 'merge' && lastAct('send')?.link?.from === 'a1' && lastAct('send')?.text.includes('On that branch:'), JSON.stringify(lastAct('send')?.link))

  // ── a long session: a turn an arc starts or ends at is never folded away
  const long = sample({ turns: 30 })
  long.nodes.find(node => node.id === 't27').from = { from: 't9', kind: 'wildcard', lead: 'wildcard from t9', text: 'Take the wildcard road from t9' }
  await page.push(long)
  await page.sleep(800)
  check('a folded session keeps both ends of an arc in view', (await count('g.node[data-key="n:t9"]')) === 1 && (await count('g.echog[data-key="x:t27"]')) === 1 && (await count('g.node.cap')) >= 1)

  check('no errors on the page', page.errors.length === 0, page.errors.join(' | '))
} catch (error) {
  check('the run finished', false, String(error.stack ?? error))
  try { await page.shot(`${out}/smoke6-crash.png`) } catch { /* no page */ }
  if (page.errors.length) console.log('page errors:', page.errors.join(' | '))
} finally {
  await page.stop()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nall passed')
process.exit(failures.length ? 1 : 0)

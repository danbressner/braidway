// The fourth pass: previews by that name, chapters that name themselves, a
// summary, what a turn changed, going back to a turn, merging a branch, what a
// road tried for real changed, Claude's questions answered here, and alerts.
import { sample, start } from './harness.mjs'

const out = process.argv[2] ?? '.'
const page = await start({ port: 47905, debugPort: 9381 })
const failures = []
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : `  → ${detail}`}`)
  if (!ok) failures.push(name)
}
const lastAct = type => page.acts.findLast(act => act.type === type)
const count = selector => page.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`)
const text = selector => page.evaluate(`(document.querySelector(${JSON.stringify(selector)}) || {}).textContent || ''`)
const draft = () => page.evaluate(`document.getElementById('draft').value`)

try {
  // ── a long session: its folded stretch asks for a name, and wears it
  const long = sample({ turns: 30 })
  await page.push(long)
  await page.open('&still')
  check('the page says it is in front of the person', lastAct('seen')?.visible === true)
  const asked = lastAct('chapters')?.list ?? []
  check('a folded stretch asks for a name, from what was asked in it', asked.length >= 1 && asked[0].turns.length >= 3 && asked[0].turns[0].startsWith('Prompt of t'), JSON.stringify(asked).slice(0, 200))
  await page.push({ type: 'chapters', titles: { [asked[0].key]: 'Wired up the bridge' } })
  await page.sleep(300)
  check('and wears it', (await text('g.node.cap .lab')) === 'Wired up the bridge', await text('g.node.cap .lab'))
  await page.click('#bFit'); await page.sleep(700)
  await page.shot(`${out}/smoke4-chapters.png`)

  // ── the rest on a shorter session
  const state = sample()
  const head = state.nodes.find(node => node.isHead)
  state.isGit = true
  state.pins = { t3: 'where it turned' }
  await page.push(state)
  await page.sleep(800)

  // ── previews, by that name
  check('the button says what to do first', (await text('g[data-key="racebtn"] text')).includes('Preview: tick roads first'), await text('g[data-key="racebtn"] text'))
  check('each road has a + to pick it', (await text(`g.chip[data-key="f:${head.id}:0"] .flag text`)) === '+')
  await page.click(`g.chip[data-key="f:${head.id}:0"] .flag circle`)
  await page.click(`g.chip[data-key="f:${head.id}:1"] .flag circle`)
  check('picking says how many will be previewed', (await text('g[data-key="racebtn"] text')).includes('Preview the 2 picked') && (await text('g[data-key="racereal"] text')).includes('Try the 2 picked for real'), await text('g[data-key="racereal"] text'))
  await page.click('g[data-key="racebtn"] rect')
  check('and previews them', JSON.stringify(lastAct('race')?.picks) === '[0,1]' && lastAct('race')?.real !== true)

  // ── what a road tried for real changed, and discarding it
  const tried = structuredClone(state)
  tried.nodes.find(node => node.isHead).roads[0].preview = { text: 'Did it.', lands: 'the export works', isReal: true, worktree: '/repo/.wt/one', branch: 'try-one', base: 'abc1234' }
  await page.push(tried); await page.sleep(500)
  check('a road tried for real says where it led', (await text(`g.chip[data-key="f:${head.id}:0"] .lands`)).includes('→ the export works'))
  await page.click('g[data-key="racesee"] rect')
  check('the comparison is titled plainly', (await text('#race h2')) === 'Where each road leads')
  await page.click('#race button', 'Show what it changed')
  check('its changes are asked for', lastAct('diff')?.id === head.id && lastAct('diff')?.index === 0, JSON.stringify(lastAct('diff')))
  await page.push({ type: 'diff', id: head.id, index: 0, text: ' src/a.ts | 2 +-\n\ndiff --git a/src/a.ts b/src/a.ts\n@@ -1,2 +1,2 @@\n-const a = 1\n+const a = 2\n const b = 3' })
  await page.sleep(300)
  check('and shown, added and removed lines told apart', (await count('#race pre.diff .add')) === 1 && (await count('#race pre.diff .del')) === 1 && (await text('#race pre.diff .add')).includes('const a = 2'))
  await page.shot(`${out}/smoke4-tried.png`)
  await page.click('#race button', 'Discard')
  check('discarding asks twice', !lastAct('discard') && (await text('#race')).includes('Really discard its worktree?'))
  await page.click('#race button', 'Really discard')
  check('then discards that work', lastAct('discard')?.id === head.id && lastAct('discard')?.index === 0)
  await page.key('Escape')

  // ── what a turn changed, under its reply
  await page.click('#bFit'); await page.sleep(700)
  await page.click('g.node[data-key="n:t4"] .dot')
  await page.push({ type: 'reply', id: 't4', parts: [{ text: 'Renamed it.' }], edits: [
    { file: '/repo/src/app.ts', old: 'const a = 1\nconst b = 2\nconst c = 3', new: 'const a = 1\nconst b = 20\nconst c = 3' },
    { file: '/repo/src/new.ts', old: '', new: 'export const fresh = true' },
  ] })
  await page.sleep(300)
  const rows = await page.evaluate(`[...document.querySelectorAll('#edits pre.diff')].map(box => [...box.children].map(row => (row.className || 'same') + ':' + row.textContent.trim()))`)
  check('an edit shows the line taken out and the line put in, the rest as it was', JSON.stringify(rows[0]) === JSON.stringify(['same:const a = 1', 'del:- const b = 2', 'add:+ const b = 20', 'same:const c = 3']), JSON.stringify(rows[0]))
  check('a file written whole shows as added', JSON.stringify(rows[1]) === JSON.stringify(['add:+ export const fresh = true']) && (await text('#edits')).includes('src/new.ts'))
  await page.shot(`${out}/smoke4-edits.png`)

  // ── going back to a turn
  await page.click('#card button', 'Go back to here')
  check('“Go back to here” asks to end the conversation at that turn', lastAct('goto')?.id === 't4')
  await page.key('Escape')
  await page.click('#bPins')
  check('the pins list each pinned turn with its note', (await count('#pop .pinrow')) === 1 && (await text('#pop .pinrow')).includes('where it turned'))
  await page.click('#pop .pinrow button', '⟲')
  check('and go back to one in a click', lastAct('goto')?.id === 't3')

  // ── merging a branch left behind
  await page.click('g.node[data-key="n:t2"] .dot')
  await page.click('#card button', 'Compare its')
  const sends = page.acts.filter(act => act.type === 'send').length
  await page.click('#race button', 'Bring this branch into where I am')
  check('a branch left behind is drafted into where the conversation stands', (await draft()).includes('On that branch:') && (await draft()).includes('I asked: Prompt of a1') && (await text('#fromBadge')).includes('merging'))
  check('and nothing is sent until the person sends it', page.acts.filter(act => act.type === 'send').length === sends)
  await page.evaluate(`document.getElementById('bReset').click()`)

  // ── a summary
  await page.click('#bSum')
  check('“Summary” asks Claude for one', !!lastAct('summary') && (await text('#race')).includes('Claude is writing it'))
  await page.push({ type: 'summary', text: '## Where it stands\n\nNearly done.\n\n## Decided\n\n- Use the browser\n- Keep the pane' })
  await page.sleep(300)
  check('and shows it to read and copy', (await count('#race.open .ranout li')) === 2 && (await count('#race.open button')) >= 2 && (await text('#race')).includes('Copy as Markdown'))
  await page.key('Escape')

  // ── a question of Claude's, answered here
  await page.push({ type: 'ask', id: 'q1', questions: [
    { question: 'Which layout?', header: 'Layout', multiSelect: false, options: [{ label: 'Lanes', description: 'Side by side' }, { label: 'List' }] },
    { question: 'Anything to avoid?', header: 'Avoid', kind: 'text', multiSelect: false, options: [] },
  ] })
  await page.sleep(300)
  check('a question Claude asks opens on the map', (await text('#race h2')) === 'Claude is asking' && (await count('#race .opt')) === 2)
  await page.click('#race button', 'Answer')
  check('it waits for every question', !lastAct('answer'))
  await page.click('#race .opt', 'Lanes')
  await page.evaluate(`(() => { const boxes = document.querySelectorAll('#race textarea.note'); boxes[1].focus() })()`)
  await page.type('no force layouts')
  await page.evaluate(`document.querySelectorAll('#race textarea.note')[1].dispatchEvent(new Event('input'))`)
  await page.shot(`${out}/smoke4-ask.png`)
  await page.click('#race > .acts button', 'Answer')
  await page.sleep(200)
  check('and answers Claude with what was picked and typed', JSON.stringify(lastAct('answer')) === JSON.stringify({ type: 'answer', id: 'q1', answers: { 'Which layout?': 'Lanes', 'Anything to avoid?': 'no force layouts' } }), JSON.stringify(lastAct('answer')))
  await page.push({ type: 'ask', id: 'q2', questions: [{ question: 'Sure?', header: 'Check', multiSelect: false, options: [{ label: 'Yes' }, { label: 'No' }] }] })
  await page.sleep(300)
  await page.click('#race button', 'Answer in Claude Code instead')
  await page.sleep(200)
  check('or passes the question to Claude Code', lastAct('answer')?.id === 'q2' && lastAct('answer')?.inTerminal === true)
  await page.push({ type: 'ask', id: 'q3', questions: [{ question: 'Again?', header: 'Check', multiSelect: false, options: [{ label: 'Yes' }, { label: 'No' }] }] })
  await page.sleep(300)
  await page.push({ type: 'asked', id: 'q3' })
  await page.sleep(300)
  check('a question answered elsewhere closes here', (await count('#race.open')) === 0)

  // ── alerts
  await page.click('#bBell')
  check('alerts switch on', (await text('#bBell')) === '🔔' && (await text('#toast')).includes('Alerts on'))
  await page.click('#bBell')
  check('and off', (await text('#bBell')) === '🔕')

  check('no errors on the page', page.errors.length === 0, page.errors.join(' | '))
} catch (error) {
  check('the run finished', false, String(error.stack ?? error))
  try { await page.shot(`${out}/smoke4-crash.png`) } catch { /* no page */ }
  if (page.errors.length) console.log('page errors:', page.errors.join(' | '))
} finally {
  await page.stop()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nall passed')
process.exit(failures.length ? 1 : 0)

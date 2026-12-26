// The third pass: what stood between the map and the terminal. A reply as it
// streams, a prompt that waits on the person, stopping a turn, slash commands,
// and files attached to a message.
import { sample, start } from './harness.mjs'

const out = process.argv[2] ?? '.'
const page = await start({ port: 47904, debugPort: 9380 })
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
  const idle = sample()
  const head = idle.nodes.find(node => node.isHead)
  await page.push(idle)
  await page.open('&still')
  check('the page asks for the session’s commands', !!lastAct('commands'))
  check('no Stop while nothing runs', !(await shown('#bStop')))

  // ── a turn runs: its words arrive as they are written
  const busy = sample({ busy: true })
  await page.push(busy)
  await page.sleep(400)
  check('Stop is offered while Claude works', await shown('#bStop'))
  await page.push({ type: 'reply', id: head.id, parts: [{ text: 'Landed already.' }, { tools: ['Bash'] }] })
  await page.push({ type: 'stream', text: 'Now arriving, **word** by' })
  await page.sleep(300)
  check('the words arriving are drawn under what has landed', (await text('#reply')).includes('Landed already.') && (await text('#reply .live')) === 'Now arriving, word by', await text('#reply'))
  await page.push({ type: 'stream', text: 'Now arriving, **word** by word, and more.' })
  await page.sleep(300)
  check('and grow as more arrive', (await text('#reply .live')).endsWith('and more.'))
  await page.shot(`${out}/smoke3-stream.png`)
  const reads = page.acts.filter(act => act.type === 'read').length
  await page.push({ type: 'stream', text: '', done: true })
  await page.sleep(300)
  check('when the step lands the page reads the settled reply', page.acts.filter(act => act.type === 'read').length === reads + 1)
  check('its words stay on show meanwhile', (await text('#reply .live')).endsWith('and more.'))
  await page.push({ type: 'reply', id: head.id, parts: [{ text: 'Landed already.' }, { tools: ['Bash'] }, { text: 'Now arriving, **word** by word, and more.' }] })
  await page.sleep(300)
  check('and give way to the settled reply', (await count('#reply .live')) === 0 && (await text('#reply')).includes('word by word, and more.'))

  // ── Claude waits on the person
  const asking = sample({ busy: true })
  asking.waiting = { for: 'permission prompt', tool: 'Bash', about: 'rm -rf build && npm run build' }
  await page.push(asking)
  await page.sleep(400)
  check('a permission prompt is announced, with what it is for', (await shown('#wait')) && (await text('#wait')).includes('needs your permission') && (await text('#wait code')) === 'rm -rf build && npm run build', await text('#wait'))
  check('and says it is answered in Claude Code', (await text('#wait')).includes('cannot answer it'))
  check('the tab’s title says so too', (await page.evaluate('document.title')).startsWith('● Waiting on you'))
  await page.shot(`${out}/smoke3-waiting.png`)
  await page.push(busy)
  await page.sleep(400)
  check('it clears when answered', !(await shown('#wait')))

  // ── stopping
  await page.click('#bStop')
  check('Stop asks Claude Code to stop the turn', !!lastAct('stop'))

  // ── a message sent while Claude works waits its turn
  await page.click('#draft')
  await page.type('and then this')
  await page.click('#bSend')
  check('a message sent mid-turn is sent to wait its turn', lastAct('send')?.text === 'and then this' && (await text('#toast')).includes('Queued'), await text('#toast'))

  // ── slash commands
  await page.push(idle)
  await page.push({ type: 'commands', list: [{ name: 'compact', description: 'Keep a summary' }, { name: 'cost', description: 'What it cost' }, { name: 'context', description: 'What fills the window' }] })
  await page.sleep(300)
  await page.click('#draft')
  await page.type('/co')
  check('typing / lists the commands that match', (await count('#cmds.open button')) === 3 && (await text('#cmds button')).includes('/compact'))
  await page.key('Tab', { windowsVirtualKeyCode: 9 })
  check('Tab completes the first', (await page.evaluate(`document.getElementById('draft').value`)) === '/compact ')
  await page.type('keep the plan')
  await page.key('Enter', { modifiers: 4, windowsVirtualKeyCode: 13 })
  check('sending runs the command, and sends no prompt', lastAct('command')?.name === 'compact' && lastAct('command')?.args === 'keep the plan' && lastAct('send')?.text === 'and then this', JSON.stringify(lastAct('command')))
  await page.push({ type: 'ran', name: 'compact', text: 'Compacted.' })
  await page.sleep(200)
  check('a short answer is a toast', (await text('#toast')) === '/compact: Compacted.')
  await page.push({ type: 'ran', name: 'context', text: '## Context\n\n- system prompt: 4k\n- messages: 90k\n\nPlenty of room left in the window for now.' })
  await page.sleep(300)
  check('a long one opens to read', (await count('#race.open .ranout li')) === 2 && (await text('#race h2')) === '/context')
  await page.key('Escape')
  await page.click('#draft')
  await page.type('/usr/local is a path, not a command')
  await page.click('#bSend')
  check('words that only start with a slash are sent as words', lastAct('send')?.text === '/usr/local is a path, not a command')

  // ── a file attached
  await page.evaluate(`attachFile(new File(['hello'], 'notes.txt', { type: 'text/plain' }))`)
  await page.sleep(300)
  check('a file is handed to Claude Code to keep', lastAct('attach')?.name === 'notes.txt' && lastAct('attach')?.base64 === 'aGVsbG8=', JSON.stringify(lastAct('attach')))
  check('and shows as attaching', (await count('#atts span.pending')) === 1)
  await page.click('#draft')
  await page.type('read this')
  await page.click('#bSend')
  check('a message waits for its file', lastAct('send')?.text === '/usr/local is a path, not a command' && (await text('#toast')).includes('Still attaching'))
  await page.push({ type: 'attached', name: 'notes.txt', path: '/data/attached-1-notes.txt' })
  await page.sleep(200)
  check('then the file is ready', (await count('#atts span')) === 1 && (await count('#atts span.pending')) === 0)
  await page.click('#bSend')
  check('and the message says where the file is', lastAct('send')?.text === 'read this\n\nAttached file to read: /data/attached-1-notes.txt', JSON.stringify(lastAct('send')))
  check('the attachment is spent', (await count('#atts span')) === 0)
  await page.evaluate(`attachFile(new File(['x'], 'bad.bin'))`)
  await page.sleep(200)
  await page.push({ type: 'attached', name: 'bad.bin', path: '', why: 'refused' })
  await page.sleep(200)
  check('a file that could not be kept is dropped, and said', (await count('#atts span')) === 0 && (await text('#toast')).includes('Could not attach bad.bin'))

  check('no errors on the page', page.errors.length === 0, page.errors.join(' | '))
} catch (error) {
  check('the run finished', false, String(error.stack ?? error))
  try { await page.shot(`${out}/smoke3-crash.png`) } catch { /* no page */ }
  if (page.errors.length) console.log('page errors:', page.errors.join(' | '))
} finally {
  await page.stop()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nall passed')
process.exit(failures.length ? 1 : 0)

// A click-through harness for the map's page: the real bridge, a headless
// Chrome driven over its debugging protocol, real mouse and key events.
// Nothing here ships with the plugin's behaviour: `node dev/smoke.mjs` runs it.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = ms => new Promise(done => setTimeout(done, ms))

export const start = async ({ port = 47901, debugPort = 9377, width = 1680, height = 950 } = {}) => {
  const token = 'smoketoken0123456789'
  const acts = []
  const lines = []
  const bridge = spawn('node', [join(root, 'map/server.mjs')], {
    env: { ...process.env, BRAIDWAY_PORT: String(port), BRAIDWAY_TOKEN: token },
  })
  let carry = ''
  bridge.stdout.on('data', chunk => {
    const parts = (carry + chunk).split('\n')
    carry = parts.pop()
    for (const line of parts) {
      if (!line) continue
      const said = JSON.parse(line)
      lines.push(said)
      if (said.act) acts.push(said.act)
    }
  })
  const base = `http://127.0.0.1:${port}`
  for (let i = 0; i < 50 && !lines.some(one => one.ready); i++) await sleep(100)
  if (!lines.some(one => one.ready)) throw new Error('the bridge did not start')
  const push = value =>
    fetch(`${base}/push`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-braidway': token },
      body: JSON.stringify(value),
    })

  const profile = mkdtempSync(join(tmpdir(), 'braidway-smoke-'))
  const chrome = spawn(
    CHROME,
    ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
      `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, `--window-size=${width},${height}`, 'about:blank'],
    { stdio: 'ignore' },
  )
  let target
  for (let i = 0; i < 80 && !target; i++) {
    await sleep(150)
    try {
      target = (await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()).find(one => one.type === 'page')
    } catch {
      // Not listening yet.
    }
  }
  if (!target) throw new Error('Chrome did not start')
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail })
  let nextId = 0
  const waiting = new Map()
  const errors = []
  socket.onmessage = event => {
    const message = JSON.parse(event.data)
    if (message.id && waiting.has(message.id)) {
      const { done, fail } = waiting.get(message.id)
      waiting.delete(message.id)
      if (message.error) fail(new Error(message.error.message))
      else done(message.result)
    } else if (message.method === 'Runtime.exceptionThrown')
      errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text)
    else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error')
      errors.push('console.error: ' + message.params.args.map(arg => arg.value ?? arg.description).join(' '))
  }
  const send = (method, params = {}) =>
    new Promise((done, fail) => {
      const id = ++nextId
      waiting.set(id, { done, fail })
      socket.send(JSON.stringify({ id, method, params }))
    })
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })

  const evaluate = async expression => {
    const got = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (got.exceptionDetails) throw new Error(got.exceptionDetails.exception?.description ?? got.exceptionDetails.text)
    return got.result.value
  }
  const goto = async url => {
    await send('Page.navigate', { url })
    await sleep(900)
  }
  const open = async (query = '') => {
    await send('Page.navigate', { url: `${base}/?t=${token}${query}` })
    await sleep(900)
  }
  /** The middle of the first element a selector finds, or of one whose text holds `text`. */
  const where = (selector, text) =>
    evaluate(`(() => {
      const all = [...document.querySelectorAll(${JSON.stringify(selector)})]
      const el = ${text === undefined ? 'all[0]' : `all.find(one => one.textContent.includes(${JSON.stringify(text)}))`}
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }
    })()`)
  const clickAt = async (x, y) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
    await sleep(120)
  }
  const click = async (selector, text) => {
    const at = await where(selector, text)
    if (!at) throw new Error(`nothing to click at ${selector}${text ? ` with "${text}"` : ''}`)
    await clickAt(at.x, at.y)
    return at
  }
  const hover = async (selector, text) => {
    const at = await where(selector, text)
    if (!at) throw new Error(`nothing to point at: ${selector}`)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x - 2, y: at.y - 2 })
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y })
    await sleep(160)
    return at
  }
  const drag = async (x0, y0, x1, y1) => {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', clickCount: 1 })
    for (let i = 1; i <= 6; i++)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0 + ((x1 - x0) * i) / 6, y: y0 + ((y1 - y0) * i) / 6, button: 'left', buttons: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y: y1, button: 'left', clickCount: 1 })
    await sleep(120)
  }
  const wheel = (x, y, deltaY, modifiers = 0) =>
    send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY, modifiers }).then(() => sleep(120))
  const key = async (name, { code = name, text, modifiers = 0, windowsVirtualKeyCode } = {}) => {
    await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key: name, code, text, modifiers, windowsVirtualKeyCode })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code, modifiers, windowsVirtualKeyCode })
    await sleep(120)
  }
  const type = text => send('Input.insertText', { text }).then(() => sleep(80))
  const shot = async name => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(name, Buffer.from(data, 'base64'))
  }
  const stop = async () => {
    try { socket.close() } catch { /* closed */ }
    chrome.kill()
    bridge.kill()
    await sleep(300)
    try { rmSync(profile, { recursive: true, force: true }) } catch { /* Chrome still letting go */ }
  }

  return { acts, lines, errors, push, open, goto, hover, evaluate, where, click, clickAt, drag, wheel, key, type, shot, stop, sleep, token, base }
}

/** A session's worth of made-up turns: a trunk, two branches left behind, roads at every turn. */
export const sample = ({ turns = 8, busy = false, charting = '' } = {}) => {
  const kinds = ['deeper', 'challenge', 'sideways', 'zoom-out', 'wildcard']
  const road = (kind, turn, more = {}) => ({
    kind,
    lead: `${kind} from ${turn}`,
    text: `Take the ${kind} road from ${turn}`,
    why: `Because ${kind}.`,
    then: [`${kind} then one`, `${kind} then two`],
    ...more,
  })
  const nodes = []
  const add = (id, up, isActive, more = {}) =>
    nodes.push({
      id, up, text: `Prompt of ${id}, in full.`, label: `Turn ${id}`, gist: `Gist of ${id}.`, tools: (nodes.length * 3) % 11,
      used: [['Bash', 2]], files: [], at: 1798130000000 + nodes.length * 60000, took: 30000, isActive, isHead: false,
      asks: [], via: '', from: null, roads: [road('deeper', id), road('challenge', id)], ...more,
    })
  for (let i = 0; i < turns; i++) {
    // The second turn has no roads charted: the one place a turn's card offers to chart them.
    add(`t${i}`, i ? `t${i - 1}` : null, true, i === 1 ? { roads: [] } : {})
    if (i === 2) { add('a0', 't2', false); add('a1', 'a0', false) }
    if (i === 4) add('b0', 't4', false, { roads: [] })
  }
  const head = nodes.findLast(node => node.isActive)
  head.isHead = true
  head.roads = kinds.map(kind => road(kind, head.id))

  return { type: 'state', session: 's', title: 'Smoke test', isCurrent: true, position: 2, total: 2, here: 'testing the map', busy, charting, isAuto: true, goal: '', pins: {}, spent: { small: [4, 12000, 900], main: [1, 80000, 700] }, isGit: false, lineage: 0, note: '', noteN: 0, nodes }
}

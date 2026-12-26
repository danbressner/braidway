// The fifth pass: what floats over the map keeps out of its own way at any
// window width, and the turn's card can be dragged wider or narrower.
import { sample, start } from './harness.mjs'

const out = process.argv[2] ?? '.'
const failures = []
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : `  → ${detail}`}`)
  if (!ok) failures.push(name)
}
const boxes = page =>
  page.evaluate(`(() => {
    const box = id => { const el = document.getElementById(id); const r = el.getBoundingClientRect(); return getComputedStyle(el).display === 'none' || r.width === 0 ? null : { l: r.left, r: r.right, t: r.top, b: r.bottom } }
    return { card: box('card'), composer: box('composer'), mini: box('mini'), legend: box('legend'), wide: innerWidth }
  })()`)
const apart = (a, b) => !a || !b || a.r <= b.l + 1 || b.r <= a.l + 1 || a.b <= b.t + 1 || b.b <= a.t + 1

let port = 47910
for (const width of [1680, 1280, 1040, 860]) {
  const page = await start({ port: port++, debugPort: 9300 + port, width, height: 820 })
  try {
    await page.push(sample())
    await page.open('&still')
    await page.sleep(400)
    let at = await boxes(page)
    check(`${width}px wide, card open: the message box and the card do not overlap`, !!at.card && apart(at.card, at.composer), JSON.stringify(at))
    check(`${width}px wide, card open: nothing else overlaps either`, apart(at.card, at.mini) && apart(at.composer, at.mini) && apart(at.card, at.legend) && apart(at.composer, at.legend))
    check(`${width}px wide: everything is inside the window`, [at.card, at.composer].every(box => box.l >= 0 && box.r <= at.wide + 1), JSON.stringify(at))
    await page.shot(`${out}/smoke5-${width}.png`)

    // dragging the card's edge
    const before = at.card.r - at.card.l
    const grip = await page.where('#card .grip')
    await page.drag(grip.x, grip.y, grip.x - 120, grip.y)
    at = await boxes(page)
    const wider = at.card.r - at.card.l
    check(`${width}px wide: dragging the card's edge makes it wider, within what the window allows`, wider > before || wider >= width - 332, `${before} → ${wider}`)
    check(`${width}px wide: and the message box moves out of its way`, apart(at.card, at.composer) && at.composer.r - at.composer.l >= 238, JSON.stringify(at))
    await page.drag(at.card.l + 4, grip.y, at.card.l + 300, grip.y)
    at = await boxes(page)
    check(`${width}px wide: dragging back makes it narrower, never under 300`, at.card.r - at.card.l < wider && at.card.r - at.card.l >= 280, String(at.card.r - at.card.l))

    // a road with a long name: its words stay inside its chip
    const long = sample()
    const roads = long.nodes.find(node => node.isHead).roads
    roads[2].lead = 'Comparing induction heating approaches'
    roads[3].lead = 'Weighing every single trade-off we found'
    await page.push(long)
    await page.sleep(700)
    const fits = await page.evaluate(`[...document.querySelectorAll('#lFuts g.chip')].map(chip => { const pill = chip.querySelector('.pill').getBoundingClientRect(), name = chip.querySelector('.name').getBoundingClientRect(); return name.right <= pill.right - 4 })`)
    check(`${width}px wide: a long road name stays inside its chip`, fits.length === 5 && fits.every(Boolean), JSON.stringify(fits))
    await page.shot(`${out}/smoke5-${width}-chips.png`)

    await page.key('Escape')
    at = await boxes(page)
    check(`${width}px wide, card closed: the message box, minimap and key do not overlap`, !at.card && apart(at.composer, at.mini) && apart(at.composer, at.legend), JSON.stringify(at))
    check(`${width}px wide: no errors on the page`, page.errors.length === 0, page.errors.join(' | '))
  } catch (error) {
    check(`${width}px wide: the run finished`, false, String(error.stack ?? error))
  } finally {
    await page.stop()
  }
}
console.log(failures.length ? `\n${failures.length} failed` : '\nall passed')
process.exit(failures.length ? 1 : 0)

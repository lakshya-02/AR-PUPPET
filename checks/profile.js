import { chromium } from 'playwright'
import { preview } from 'vite'
import { resolve } from 'node:path'
if (!process.env.PUPPET_CAMERA) throw Error('Set PUPPET_CAMERA to a synthetic two-hand Y4M fixture')
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const url = server.resolvedUrls.local[0]
const b = await chromium.launch({
  channel: 'chrome',
  args: [
    '--use-fake-device-for-media-stream',
    '--use-file-for-fake-video-capture=' + resolve(process.env.PUPPET_CAMERA),
    '--enable-precise-memory-info',
  ],
})
try {
  const p = await b.newPage({ permissions: ['camera'], viewport: { width: 1366, height: 768 } })
  p.setDefaultTimeout(15000)
  p.on('pageerror', console.error)
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 180))
  })
  await p.addInitScript(() => {
    window.draws = 0
    window.times = []
    window.gest = []
    window.strums = []
    const draw = WebGL2RenderingContext.prototype.drawElements
    WebGL2RenderingContext.prototype.drawElements = function (...a) {
      if (window.trigger) {
        gest.push(performance.now() - trigger)
        window.trigger = 0
      }
      window.draws++
      return draw.apply(this, a)
    }
    let last = 0
    requestAnimationFrame(function loop(t) {
      if (draws) {
        times.push([t - last, draws])
        last = t
        window.draws = 0
      }
      requestAnimationFrame(loop)
    })
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...a) {
      if (window.hit) {
        strums.push(performance.now() - hit)
        window.hit = 0
      }
      return start.apply(this, a)
    }
    window.addEventListener(
      'click',
      (e) => {
        if (e.target.closest('#play')) window.hit = performance.now()
        if (e.target.closest('#cues')) window.trigger = performance.now()
      },
      true,
    )
    const WorkerClass = Worker
    window.Worker = class extends WorkerClass {
      constructor(...args) {
        super(...args)
        let t = performance.now()
        this.addEventListener('message', (e) => {
          if (e.data.ready) window.model = performance.now() - t
        })
      }
    }
  })
  await p.goto(url)
  console.log(
    'root',
    await p.evaluate(() => [
      performance.now(),
      performance.getEntriesByType('resource').reduce((a, r) => a + r.decodedBodySize, 0),
    ]),
  )
  await p.click('#launch')
  await p.waitForFunction(() => window.times.length)
  console.log('studio', await p.evaluate(() => times[0]))
  await p.getByText('Theatre', { exact: true }).click()
  for (let i = 0; i < 4; i++) {
    await p.click('#cues button:first-child')
    await p.waitForTimeout(220)
  }
  await p.getByText('Music', { exact: true }).click()
  for (let i = 0; i < 4; i++) {
    await p.click('#play button:first-child')
    await p.waitForTimeout(200)
  }
  await p.check('#debug')
  await p.click('#camera')
  await p.waitForFunction(
    () => document.querySelector('#status').innerText.match(/Tracking/g)?.length === 2,
  )
  await p.waitForTimeout(1800)
  console.log(
    await p.evaluate(() => {
      times.length = 0
      return [model, gest, strums, performance.memory.usedJSHeapSize]
    }),
  )
  for (let i = 0; i < 12; i++) {
    await p.waitForTimeout(5000)
    console.log(
      await p.locator('#metrics').innerText(),
      await p.evaluate(() => {
        let a = times.splice(0)
        return [
          performance.memory.usedJSHeapSize,
          a.length,
          a.map((v) => v[0]).sort((a, b) => a - b)[Math.floor(a.length * 0.95)],
          a.at(-1),
        ]
      }),
    )
  }
} finally {
  await b.close()
  await server.close()
}

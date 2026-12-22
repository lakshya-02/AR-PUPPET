import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { resolve } from 'node:path'

const fixture = process.env.PUPPET_CAMERA
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
let browser
try {
  browser = await chromium.launch({
    channel: process.env.PUPPET_BROWSER || 'chrome',
    args: [
      '--enable-unsafe-swiftshader',
      '--use-fake-device-for-media-stream',
      ...(fixture ? ['--use-file-for-fake-video-capture=' + resolve(fixture)] : []),
    ],
  })
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  page.setDefaultTimeout(30000)
  const errors = []
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 260))
  })
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) =>
    assert.equal(new URL(request.url()).origin, new URL(server.resolvedUrls.local[0]).origin),
  )
  await page.addInitScript(() => {
    const create = AudioContext.prototype.createBufferSource
    window.sounded = 0
    AudioContext.prototype.createBufferSource = function () {
      window.audio = this
      const source = create.call(this),
        start = source.start
      source.start = function (time) {
        if (source.buffer.getChannelData(0).some((v) => Math.abs(v) > 0.1)) window.sounded++
        return start.call(this, time)
      }
      return source
    }
  })
  const $ = (q) => page.locator(q)
  const mode = (name) => page.locator('#modes').getByText(name, { exact: true }).click()
  const response = await page.goto(server.resolvedUrls.local[0])
  const policy = response.headers()['content-security-policy']
  assert.match(policy, /frame-ancestors 'none'/)
  assert.match(policy, /connect-src 'self' data: blob:;/)
  let workerPolicy
  page.on('response', (r) => {
    if (r.url().includes('/assets/landmarks-')) workerPolicy = r.headers()['content-security-policy']
  })
  assert.equal(
    await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .some((r) => r.name.includes('studio-') || r.name.endsWith('.task')),
    ),
    false,
  )
  await $('#launch').click()
  await page.waitForLoadState('networkidle')
  assert.equal(await page.title(), 'Puppet Studio')
  assert.equal(await $('.dot:visible').count(), 5)
  for (const [width, height] of [
    [320, 640],
    [390, 844],
    [768, 1024],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height })
    await mode('Duo')
    assert.equal(await $('.dot:visible').count(), 10)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.ok(
      await page.evaluate(() => {
        const stage = document.querySelector('#stage').getBoundingClientRect()
        return stage.width > 250 && stage.height > 270 && stage.right <= innerWidth
      }),
    )
  }
  await $('#players button:last-child').click()
  await $('#preset').selectOption('Cartoon Dancer')
  await $('#advanced summary').click()
  await $('#sensitivity').press('ArrowRight')
  await $('#mapping select').first().selectOption('2')
  assert.equal(await $('#mapping select').nth(2).inputValue(), '0')
  await $('#players button:first-child').click()
  assert.equal(await $('#mapping select').first().inputValue(), '0')
  assert.equal(await $('#sensitivity').inputValue(), '1.2')
  assert.equal(await $('#preset').inputValue(), 'Classic Wooden Marionette')
  await $('#strings').click()
  assert.ok(await $('#threads').isHidden())
  await $('#showMarkers').click()
  assert.equal(await $('.dot:visible').count(), 0)
  await $('#reset').click()
  await mode('Theatre')
  await $('#sync').click()
  assert.equal(await $('#assist').inputValue(), 'Dance')
  assert.ok(await $('#drapes').isVisible())
  await $('#sync').click()
  await mode('Music')
  assert.equal(await $('#character').inputValue(), 'Guitarist')
  await $('#play button').first().click()
  await page.waitForFunction(() => window.sounded === 5)
  await page.waitForTimeout(250)
  // Make the flick duration independent of CDP round trips on software-rendered CI.
  const dot = await $('.dot').nth(1).boundingBox()
  const input = await page.context().newCDPSession(page)
  const start = await page.evaluate(() => Date.now() / 1000)
  const drag = (type, dy, ms) =>
    input.send('Input.dispatchMouseEvent', {
      type,
      x: dot.x + dot.width / 2,
      y: dot.y + dot.height / 2 + dy,
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: 1,
      timestamp: start + ms / 1000,
    })
  await drag('mousePressed', 0, 0)
  await drag('mouseMoved', 160, 80)
  await drag('mouseReleased', 160, 90)
  await input.detach()
  assert.equal(await page.evaluate(() => window.sounded), 11)
  assert.equal(await $('#chord').inputValue(), 'G')
  await page.context().grantPermissions([])
  await $('#camera').click()
  await page.getByText(/Camera permission denied/).waitFor()
  assert.equal(await page.evaluate(() => window.audio.state), 'closed')
  await page.context().grantPermissions(['camera'])
  await $('#players button:last-child').click()
  await $('#assist').selectOption('Dance')
  await $('#players button:first-child').click()
  await $('#debug').check()
  await $('#camera').click()
  await page.waitForFunction(() =>
    /Tracking|Show an open hand/.test(document.querySelector('#status').textContent),
  )
  if (fixture) {
    await page.waitForFunction(
      () => document.querySelector('#status').innerText.match(/Tracking/g)?.length === 2,
    )
    await $('#calibrate').click()
    const x = Number(await $('#threads line').first().getAttribute('x1'))
    await $('#mirror').click()
    await page.waitForTimeout(450)
    assert.ok(
      Math.abs(
        x +
          Number(await $('#threads line').first().getAttribute('x1')) -
          (await $('#stage').boundingBox()).width,
      ) < 15,
    )
    for (let i = 0; i < 4; i++) {
      await page.waitForTimeout(1100)
      console.log(await $('#metrics').innerText())
    }
    await mode('Solo')
    await page.getByText('Tracking hand', { exact: true }).waitFor()
    await mode('Duo')
    await page.waitForFunction(
      () => document.querySelector('#status').innerText.match(/Tracking/g)?.length === 2,
    )
  }
  const track = await page.evaluateHandle(() => document.querySelector('video').srcObject.getTracks()[0])
  await mode('Music')
  await $('#play button').nth(1).click()
  await $('#camera').click()
  assert.equal(await track.evaluate((t) => t.readyState), 'ended')
  assert.equal(await page.evaluate(() => window.audio.state), 'closed')
  assert.equal(await page.evaluate(() => document.querySelector('video').srcObject), null)
  assert.equal(workerPolicy, policy)
  for (let i = 0; i < 2; i++) {
    await $('#camera').click()
    await page.waitForFunction(() => document.querySelector('video').srcObject)
    const stream = await page.evaluateHandle(() => document.querySelector('video').srcObject)
    await $('#camera').click()
    assert.equal(await stream.evaluate((s) => s.active), false)
  }
  await page.route('**/hand_landmarker.task', (r) => r.abort())
  await $('#camera').click()
  await page.getByText(/Hand tracking failed/).waitFor()
  assert.equal(await page.evaluate(() => document.querySelector('video').srcObject), null)
  await page.unroute('**/hand_landmarker.task')
  await page.evaluate(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (options) => {
      assertLocal(options)
      const stream = await original(options)
      window.pendingStream = stream
      await new Promise((resolve) => {
        window.resolveCamera = resolve
      })
      return stream
    }
    function assertLocal(options) {
      if (options.audio !== false) throw Error('Microphone requested')
    }
  })
  await $('#camera').click()
  await page.waitForFunction(() => window.resolveCamera)
  await $('#camera').click()
  await page.evaluate(() => window.resolveCamera())
  await page.waitForFunction(() => !window.pendingStream.active)
  for (const [name, text] of [
    ['NotFoundError', 'No camera found'],
    ['NotReadableError', 'Camera unavailable'],
    ['OverconstrainedError', 'Rear camera unavailable'],
  ]) {
    await page.evaluate((name) => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('', name))
    }, name)
    await $('#camera').click()
    await page.getByText(new RegExp(text)).waitFor()
  }
  await page.evaluate(() => {
    window.AudioContext = class {
      constructor() {
        throw Error('Unavailable')
      }
    }
  })
  await $('#play button').first().click()
  await page.getByText(/Audio unavailable/).waitFor()
  assert.deepEqual(errors, [])
  console.log('Browser checks passed')
} finally {
  await browser?.close()
  await server.close()
}

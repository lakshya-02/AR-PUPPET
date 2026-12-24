// Local-only integration checks. The fixture is supplied by the owner; no
// camera frames or landmark arrays leave the computer or enter Git history.
import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium, devices, webkit } from 'playwright'
import { preview } from 'vite'
const fixture = process.env.PUPPET_CAMERA
const image = process.env.PUPPET_HAND_IMAGE
if (!fixture || !image)
  throw Error('Set PUPPET_CAMERA (two-hand Y4M) and PUPPET_HAND_IMAGE (a still from the same fixture).')
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const origin = server.resolvedUrls.local[0]
const iPad = {
  ...devices['iPad Mini'],
  userAgent:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
}
const iPhone = { ...devices['iPhone 13'] }
const iOSChrome = { ...iPhone, userAgent: iPhone.userAgent.replace('Version/', 'CriOS/') }
const profiles = [
  ['desktop Chrome', {}, false, false],
  ['Android profile', devices['Pixel 7'], false, false],
  ['iPhone Safari UA', iPhone, true, false],
  ['iPhone Chrome UA', iOSChrome, true, false],
  ['desktop-mode iPad UA', iPad, true, false],
  ['iPad frozen frame metadata', iPad, true, true],
]
let browser
try {
  browser = await chromium.launch({
    channel: 'chrome',
    args: [
      '--enable-unsafe-swiftshader',
      '--use-fake-device-for-media-stream',
      '--use-file-for-fake-video-capture=' + resolve(fixture),
    ],
  })
  for (const [name, profile, ios, freeze] of profiles) {
    const context = await browser.newContext({ ...profile, permissions: ['camera'] })
    try {
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('request', (request) =>
        assert.equal(new URL(request.url()).origin, new URL(origin).origin),
      )
      if (ios)
        await page.addInitScript(
          ({ freeze }) => {
            Object.defineProperty(navigator, 'platform', { value: 'MacIntel' })
            Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 })
            if (freeze) {
              const original = HTMLVideoElement.prototype.requestVideoFrameCallback
              HTMLVideoElement.prototype.requestVideoFrameCallback = function (fn) {
                return original.call(this, (now, m) =>
                  fn(now, { ...m, mediaTime: 0, presentedFrames: 0 }),
                )
              }
            }
          },
          { freeze },
        )
      await page.goto(origin + 'studio.html')
      const duo = page.locator('#modes').getByText('Duo', { exact: true })
      const two = await duo.isVisible()
      if (two) await duo.click()
      const expected = two ? 2 : 1
      const track = async () => {
        await page.locator('#camera').click()
        await page.locator('#tracking-info').click()
        await page.waitForFunction(
          (n) =>
            document.querySelector('#stage').classList.contains('tracked') &&
            document.querySelector('#metrics').textContent.includes(`${n} raw / ${n} usable`) &&
            document.querySelector('#metrics').textContent.includes(`${n} hands`),
          expected,
          { timeout: 30000 },
        )
        if (freeze)
          await page.waitForFunction(
            () => document.querySelector('#metrics').textContent.includes('/RAF)'),
            {},
            { timeout: 10000 },
          )
        assert.equal(await page.locator('#tracking-info').getAttribute('aria-expanded'), 'true')
      }
      await track()
      if (two) {
        await page.setViewportSize({ width: 1024, height: 768 })
        await page.waitForFunction(() =>
          document.querySelector('#metrics').textContent.includes('2 raw / 2 usable'),
        )
        await page.locator('#modes').getByText('Solo', { exact: true }).click()
        await page.waitForFunction(() =>
          document.querySelector('#metrics').textContent.includes('1 raw / 1 usable'),
        )
        await page.locator('#modes').getByText('Duo', { exact: true }).click()
        await page.waitForFunction(() =>
          document.querySelector('#metrics').textContent.includes('2 raw / 2 usable'),
        )
      }
      const stream = await page.evaluateHandle(() => document.querySelector('#stage video').srcObject)
      await page.locator('#camera').click()
      assert.equal(await stream.evaluate((s) => s.active), false)
      assert.ok(await page.locator('#tracking-info').isHidden())
      if (freeze) {
        await track()
        const backgroundStream = await page.evaluateHandle(
          () => document.querySelector('#stage video').srcObject,
        )
        await page.evaluate(() => {
          Object.defineProperty(document, 'hidden', { configurable: true, value: true })
          document.dispatchEvent(new Event('visibilitychange'))
        })
        assert.equal(await backgroundStream.evaluate((s) => s.active), false)
        assert.match(await page.locator('#notice').textContent(), /Camera stopped while away/)
        await page.evaluate(() => {
          delete document.hidden
          document.dispatchEvent(new Event('visibilitychange'))
        })
        await track()
        await page.locator('#camera').click()
      }
      assert.deepEqual(errors, [])
      console.log(
        name +
          ': ' +
          expected +
          ' detected, calibrated, tracking, and released camera fixture; ' +
          (freeze ? 'clock fallback, background release, and restart verified' : 'normal path'),
      )
    } finally {
      await context.close()
    }
  }
} finally {
  await browser?.close()
  await server.close()
}
// The Windows WebKit runner does not expose live media capture; exercise the
// actual CPU WASM model with local still pixels rather than pretend otherwise.
const staticServer = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const asset = (await readdir('dist/assets')).find(
  (name) => name.startsWith('landmarks-main-') && name.endsWith('.js'),
)
try {
  browser = await webkit.launch()
  for (const [name, profile] of [
    ['WebKit iPad', devices['iPad Mini']],
    ['WebKit iPhone', devices['iPhone 13']],
  ]) {
    const page = await browser.newPage(profile)
    try {
      await page.route('**/qa-hand.png', (r) =>
        r.fulfill({ path: resolve(image), contentType: 'image/png' }),
      )
      await page.goto(staticServer.resolvedUrls.local[0] + 'studio.html')
      const counts = await page.evaluate(async (asset) => {
        const { createMainDetector } = await import('/assets/' + asset)
        const detector = await createMainDetector()
        try {
          const img = new Image()
          img.src = '/qa-hand.png'
          await img.decode()
          const c = document.createElement('canvas')
          c.width = img.naturalWidth
          c.height = img.naturalHeight
          c.getContext('2d').drawImage(img, 0, 0)
          const observations = []
          for (let n = 0; n < 4; n++) {
            const result = detector.detectForVideo(c, performance.now())
            observations.push(result.landmarks.filter((hand) => hand.length === 21).length)
          }
          await detector.setOptions({ numHands: 1 })
          const one = detector
            .detectForVideo(c, performance.now())
            .landmarks.filter((hand) => hand.length === 21).length
          return { observations, one }
        } finally {
          detector.close()
        }
      }, asset)
      assert.deepEqual(counts.observations, [2, 2, 2, 2])
      assert.equal(counts.one, 1)
      console.log(
        name + ': CPU WASM fixture detected two hands and one-hand mode (not a live camera test)',
      )
    } finally {
      await page.close()
    }
  }
} finally {
  await browser?.close()
  await staticServer.close()
}

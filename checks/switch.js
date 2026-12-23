import { chromium } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
const fixture = process.env.PUPPET_CAMERA
const server = await preview({ preview: { port: 0, host: '127.0.0.1' } })
const browser = await chromium.launch({
  channel: 'chrome',
  args: [
    '--enable-unsafe-swiftshader',
    '--use-fake-device-for-media-stream',
    ...(fixture ? ['--use-file-for-fake-video-capture=' + resolve(fixture)] : []),
  ],
})
try {
  const p = await browser.newPage({ permissions: ['camera'], viewport: { width: 390, height: 844 } })
  await p.addInitScript(() => {
    const media = navigator.mediaDevices
    const capture = media.getUserMedia.bind(media)
    window.streams = []
    window.overlap = false
    window.cameraConstraints = []
    window.recordingChunks = 0
    const NativeRecorder = window.MediaRecorder
    window.MediaRecorder = class extends NativeRecorder {
      constructor(...args) {
        super(...args)
        this.addEventListener('dataavailable', (event) => {
          if (event.data.size) window.recordingChunks++
        })
      }
    }
    media.enumerateDevices = async () =>
      ['Front', 'Rear'].map((label) => ({ kind: 'videoinput', label, deviceId: label }))
    media.getUserMedia = async ({ video, audio }) => {
      window.cameraConstraints.push(video)
      if (audio !== false || window.streams.some((s) => s.active)) window.overlap = true
      const rear = video.deviceId?.exact === 'Rear' || video.facingMode?.exact === 'environment'
      if (window.fail && rear) throw new DOMException('busy', 'NotReadableError')
      if (window.holdNextCapture) {
        window.holdNextCapture = false
        await new Promise((resolve) => {
          window.resumeCapture = resolve
        })
      }
      const stream = await capture({ video: true, audio: false })
      window.streams.push(stream)
      const t = stream.getVideoTracks()[0]
      const settings = t.getSettings()
      t.getSettings = () => ({
        ...settings,
        deviceId: rear ? 'Rear' : 'Front',
        facingMode: rear ? 'environment' : 'user',
      })
      return stream
    }
  })
  await p.goto((process.env.STUDIO_ORIGIN || server.resolvedUrls.local[0]) + 'studio.html')
  const $ = (q) => p.locator(q)
  const toolbarParent = () => $('#stage-tools').evaluate((tools) => tools.parentElement.id)
  assert.equal(await toolbarParent(), 'mobile-stage-tools')
  assert.ok(await $('#mobile-stage-tools').isVisible())
  await $('#modes').getByText('Duo').click()
  assert.equal(await $('#more-tools').evaluate((details) => details.open), false)
  assert.ok(await $('#advanced').isHidden())
  await $('#more-tools > summary').click()
  await $('#advanced > summary').click()
  await $('#assist').selectOption('Dance')
  await $('#preset').selectOption('Classic Wooden Marionette')
  await $('#panel').click()
  assert.ok(await $('#character').isHidden())
  await $('#camera').click()
  await $('#flip').waitFor()
  const mirrored = () => p.evaluate(() => document.querySelector('video').classList.contains('mirrored'))
  assert.ok(await mirrored())
  await p.waitForFunction(() => !document.querySelector('#camera-source').hidden)
  assert.equal(await $('#camera-source').inputValue(), 'Front')
  const requested = await p.evaluate(() => window.cameraConstraints[0])
  assert.equal(requested.width.ideal, 720)
  assert.equal(requested.height.ideal, 960)
  assert.equal(requested.aspectRatio.ideal, 0.75)
  assert.equal(await toolbarParent(), 'mobile-stage-tools')
  const stageBounds = await $('#stage').boundingBox()
  const toolsBounds = await $('#stage-tools').boundingBox()
  assert.ok(toolsBounds.y >= stageBounds.y + stageBounds.height - 1)
  await $('#expand').click()
  assert.equal(await toolbarParent(), 'stage')
  await $('#clean-preview').click()
  assert.equal(await $('#clean-preview').getAttribute('aria-pressed'), 'true')
  await $('#expand').click()
  assert.equal(await toolbarParent(), 'mobile-stage-tools')
  assert.equal(await $('#clean-preview').getAttribute('aria-pressed'), 'true')
  assert.ok(await $('#expand').isHidden())
  await $('#clean-preview').click()
  assert.equal(await $('#clean-preview').getAttribute('aria-pressed'), 'false')
  assert.ok(await $('#expand').isVisible())
  await p.evaluate(() => {
    window.holdNextCapture = true
  })
  await $('#camera-source').selectOption('Rear')
  await p.waitForFunction(() => window.resumeCapture)
  // The old device selector cannot interrupt an unfinished camera transition.
  assert.equal(await $('#camera-source').isDisabled(), true)
  assert.equal(
    await $('#stage').evaluate((stage) => stage.classList.contains('camera-transition')),
    true,
  )
  await p.evaluate(() => window.resumeCapture())
  await p.waitForFunction(() => !document.querySelector('video').classList.contains('mirrored'))
  await $('#camera-source').selectOption('Front')
  await p.waitForFunction(() => document.querySelector('video').classList.contains('mirrored'))
  await p.waitForFunction(
    () => !document.querySelector('#stage').classList.contains('camera-transition'),
  )
  await $('#flip').waitFor()
  assert.equal(await $('#camera-source').inputValue(), 'Front')
  const tracked = () =>
    p.waitForFunction(() => document.querySelector('#status').innerText.match(/Tracking/g)?.length === 2)
  if (fixture) await tracked()
  const marker = () => $('#threads line').first().getAttribute('x1').then(Number)
  const x = await marker()
  await p.evaluate(() => {
    for (let i = 0; i < 5; i++) document.querySelector('#flip').click()
  })
  await $('#flip').waitFor()
  assert.equal(await mirrored(), false)
  if (fixture) {
    await tracked()
    await p.waitForTimeout(300)
    assert.ok(Math.abs(x + (await marker()) - (await $('#stage').boundingBox()).width) < 15)
  }
  await $('#theme').click()
  await p.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  assert.equal(await p.evaluate(() => window.streams.length), 4)
  assert.equal(await $('#character').inputValue(), 'Kathputli')
  assert.equal(await $('#assist').inputValue(), 'Dance')
  assert.equal(await $('#preset').inputValue(), 'Classic Wooden Marionette')
  await $('#flip').click()
  await $('#flip').waitFor()
  assert.ok(await mirrored())
  await p.evaluate(() => {
    window.fail = true
  })
  await $('#flip').click()
  await p.getByText(/Restored the previous/).waitFor()
  assert.ok(await mirrored())
  await $('#record-video').click()
  await p.waitForFunction(() => window.recordingChunks > 0)
  await $('#camera').click()
  await $('#download-recording').waitFor()
  assert.equal(await toolbarParent(), 'mobile-stage-tools')
  const finalTake = await $('#download-recording').getAttribute('href')
  await p.setViewportSize({ width: 844, height: 390 })
  await p.waitForFunction(() => document.querySelector('#stage-tools').parentElement.id === 'stage')
  assert.ok(await $('#mobile-stage-tools').isHidden())
  await p.setViewportSize({ width: 390, height: 844 })
  await p.waitForFunction(
    () => document.querySelector('#stage-tools').parentElement.id === 'mobile-stage-tools',
  )
  assert.equal(await $('#download-recording').getAttribute('href'), finalTake)
  assert.equal(await $('#record-video').innerText(), 'Record video')
  assert.equal(await $('#clean-preview').getAttribute('aria-pressed'), 'false')
  assert.ok(
    await p.evaluate(
      () => !window.overlap && window.streams.length === 6 && window.streams.every((s) => !s.active),
    ),
  )
  console.log('Simulated camera switch, state, recovery and cleanup passed')
} finally {
  await browser.close()
  await server.close()
}

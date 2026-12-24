import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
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
  const context = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    acceptDownloads: true,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(30000)
  const errors = []
  let expectModelAbort = false
  page.on('console', (m) => {
    const expectedAbort =
      expectModelAbort &&
      m.text() === 'Failed to load resource: net::ERR_FAILED' &&
      m.location().url === server.resolvedUrls.local[0] + 'hand_landmarker.task'
    if (m.type() === 'error' && !expectedAbort) errors.push(m.text().slice(0, 260))
  })
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) =>
    assert.equal(new URL(request.url()).origin, new URL(server.resolvedUrls.local[0]).origin),
  )
  await page.addInitScript(() => {
    window.voiceMicStarts = 0
    class FakeRecognition {
      static async available() {
        return 'available'
      }
      static async install() {
        return true
      }
      get processLocally() {
        return this.local
      }
      set processLocally(value) {
        this.local = value
      }
      start() {
        window.voiceMicStarts++
        window.fakeSpeech = this
      }
      abort() {
        this.aborted = true
      }
    }
    Object.defineProperty(window, 'SpeechRecognition', { value: FakeRecognition, configurable: true })
    const NativeRecorder = window.MediaRecorder
    window.recordingChunks = 0
    window.MediaRecorder = class extends NativeRecorder {
      constructor(...args) {
        super(...args)
        this.addEventListener('dataavailable', (event) => {
          if (event.data.size) window.recordingChunks++
        })
      }
    }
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
  assert.match(response.headers()['permissions-policy'], /microphone=\(\)/)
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
  const studioResponse = page.waitForResponse((r) => r.url().endsWith('/studio.html'))
  await $('#launch').click()
  assert.match((await studioResponse).headers()['permissions-policy'], /microphone=\(self\)/)
  await page.waitForLoadState('networkidle')
  assert.equal(await page.title(), 'Puppet Studio')
  assert.deepEqual(await $('#modes button').allTextContents(), ['Music', 'Solo', 'Duo'])
  assert.equal(await $('.dot:visible').count(), 5)
  assert.equal(await $('#character').inputValue(), 'Guitarist')
  assert.equal(await $('#cast-label').innerText(), 'Guitarist')
  assert.equal(await $('#modes button[aria-pressed="true"]').innerText(), 'Music')
  assert.ok(await $('#character').isHidden())
  assert.ok(await $('#character').isDisabled())
  assert.ok(await $('#import').isHidden())
  assert.equal(await $('#more-tools').evaluate((details) => details.open), false)
  for (const id of [
    '#animation',
    '#sound',
    '#actions',
    '#advanced',
    '#reset',
    '#assist',
    '#volume',
    '#mute',
    '#specialty',
    '#play',
  ])
    assert.ok(await $(id).isHidden(), `${id} must start collapsed`)
  assert.ok(await $('#camera').isVisible())
  assert.ok(await $('#cast-description').isVisible())
  assert.match(await $('#cast-description').innerText(), /move any finger/i)
  assert.ok(await $('#record-video').isVisible())
  await $('#more-tools > summary').click()
  assert.ok(await $('#advanced > summary').isVisible())
  await mode('Duo')
  assert.equal(await $('#character').inputValue(), 'Kathputli')
  await $('#players button:last-child').click()
  assert.equal(await $('#character').inputValue(), 'Folk Dancer')
  await $('#players button:first-child').click()
  assert.equal(await $('#cast-label').innerText(), 'Kathputli + Folk Dancer')
  assert.ok(await $('#character').isDisabled())
  await mode('Music')
  assert.equal(await $('#character').inputValue(), 'Guitarist')
  assert.equal(await $('#cast-label').innerText(), 'Guitarist')
  assert.match(await $('#cast-description').innerText(), /move any finger/i)
  if (!(await $('#sound').evaluate((d) => d.open))) await $('#sound summary').click()
  assert.ok(await $('#volume').isVisible())
  assert.ok(await $('#mute').isVisible())
  assert.ok(await $('#character').isHidden())
  assert.ok(await $('#character').isDisabled())
  assert.equal(await $('.dot:visible').count(), 5)
  assert.ok(await $('#players').isHidden())
  assert.equal(await $('#partnerRow').count(), 0)
  await mode('Duo')
  assert.equal(await $('#character').inputValue(), 'Kathputli')
  assert.equal(await $('#cast-label').innerText(), 'Kathputli + Folk Dancer')
  await $('#players button:last-child').click()
  assert.equal(await $('#character').inputValue(), 'Folk Dancer')
  await mode('Solo')
  assert.equal(await $('#character').inputValue(), 'Street Star')
  await $('#reset').click()
  assert.equal(await $('#character').inputValue(), 'Guitarist')
  await mode('Solo')
  await $('#actions summary').click()
  await $('#voice-cue').click()
  assert.equal(await page.evaluate(() => window.voiceMicStarts), 1)
  assert.match(await $('#voice-status').innerText(), /Starting local listener/)
  await page.evaluate(() => window.fakeSpeech.onstart())
  assert.match(await $('#voice-status').innerText(), /Listening locally/)
  await page.evaluate(() =>
    window.fakeSpeech.onresult({
      resultIndex: 0,
      results: [Object.assign([{ transcript: 'jump' }], { isFinal: true })],
    }),
  )
  assert.match(await $('#voice-status').innerText(), /Jump cue recognized/)
  assert.equal(await page.evaluate(() => window.fakeSpeech.aborted), true)
  await $('#voice-cue').click()
  await mode('Duo')
  assert.equal(await page.evaluate(() => window.fakeSpeech.aborted), true)
  await mode('Solo')
  if (!(await $('#actions').evaluate((detail) => detail.open))) await $('#actions summary').click()
  await $('#voice-cue').click()
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  assert.equal(await page.evaluate(() => window.fakeSpeech.aborted), true)
  if (await $('#actions').evaluate((detail) => detail.open)) await $('#actions summary').click()
  for (const [width, height] of [
    [320, 640],
    [390, 844],
    [768, 1024],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height })
    const expectedToolbar = width <= 880 && height > width ? 'mobile-stage-tools' : 'stage'
    await page.waitForFunction(
      (holder) => document.querySelector('#stage-tools').parentElement.id === holder,
      expectedToolbar,
    )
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
  if (!(await $('#advanced').evaluate((d) => d.open))) await $('#advanced > summary').click()
  assert.ok(await $('#fine-tune').isVisible())
  assert.equal(await $('#fine-tune').evaluate((d) => d.open), false)
  assert.ok(await $('#sensitivity').isHidden())
  await $('#fine-tune > summary').click()
  await $('#preset').selectOption('Natural Swing')
  await $('#sensitivity').press('ArrowRight')
  await $('#mapping select').first().selectOption('2')
  assert.equal(await $('#mapping select').nth(2).inputValue(), '0')
  await $('#players button:first-child').click()
  assert.equal(await $('#mapping select').first().inputValue(), '0')
  assert.equal(await $('#sensitivity').inputValue(), '1.2')
  assert.equal(await $('#preset').inputValue(), 'Auto')
  await $('#strings').click()
  assert.ok(await $('#threads').isHidden())
  await $('#showMarkers').click()
  assert.equal(await $('.dot:visible').count(), 0)
  await $('#reset').click()
  assert.ok(await $('#specialty').isHidden())
  // Excluded characters and imported models must not be reachable through the released Studio.
  assert.ok(await $('#character').isDisabled())
  assert.ok(await $('#import').isHidden())
  assert.ok(await $('#specialty').isHidden())
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.setViewportSize({ width: 1366, height: 768 })
  assert.equal(await $('#character').inputValue(), 'Guitarist')
  await mode('Solo')
  await $('#clean-preview').click()
  assert.equal(await $('#clean-preview').getAttribute('aria-pressed'), 'true')
  assert.ok(await $('#threads').isHidden())
  await $('#clean-preview').click()
  await $('#animation summary').click()
  await $('#capture-pose').click()
  assert.match(await $('#animation-status').innerText(), /Pose 1 captured/)
  await $('.dot').first().press('ArrowRight')
  await page.waitForTimeout(100)
  await $('#capture-pose').click()
  assert.equal(await $('#playhead').getAttribute('max'), '1000')
  // A half-second remainder can expire before Playwright's next click on a slow GPU.
  // Use a valid long transition for manual pause, and seek near the end for completion.
  await $('#keyframes button').first().click()
  await $('#pose-duration').fill('10000')
  await $('#pose-duration').press('Tab')
  assert.equal(await $('#playhead').getAttribute('max'), '10000')
  assert.equal(
    await $('#live-controls').isDisabled(),
    false,
    'editing timing keeps authored preview active',
  )
  const seek = (value) =>
    $('#playhead').evaluate((input, value) => {
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }, value)
  const play = $('#play-animation')
  await seek('500')
  await play.click()
  await page.waitForFunction(() => Number(document.querySelector('#playhead').value) > 500)
  assert.equal(await play.innerText(), 'Pause')
  await play.click()
  assert.equal(await play.innerText(), 'Play')
  const paused = Number(await $('#playhead').inputValue())
  assert.ok(paused > 500 && paused < 10000, 'manual pause must stop before the end')
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  )
  assert.equal(Number(await $('#playhead').inputValue()), paused)
  await seek('9500')
  await play.click()
  await page.waitForFunction(
    () =>
      document.querySelector('#playhead').value === '10000' &&
      document.querySelector('#play-animation').textContent === 'Play',
  )
  assert.equal(await play.innerText(), 'Play')
  await play.click()
  await page.waitForFunction(() => Number(document.querySelector('#playhead').value) < 10000)
  assert.equal(await play.innerText(), 'Pause')
  await play.click()
  assert.equal(await play.innerText(), 'Play')
  await $('#delete-pose').click()
  assert.equal(await $('#keyframes li').count(), 1)
  await $('#undo-animation').click()
  assert.equal(await $('#keyframes li').count(), 2)
  await $('#redo-animation').click()
  assert.equal(await $('#keyframes li').count(), 1)
  await $('#undo-animation').click()
  const sequenceDownloadPromise = page.waitForEvent('download')
  await $('#save-sequence').click()
  await $('#download-sequence').click()
  const sequenceDownload = await sequenceDownloadPromise
  const sequencePath = await sequenceDownload.path()
  assert.ok(sequencePath)
  const sequenceFile = await readFile(sequencePath, 'utf8')
  assert.equal(JSON.parse(sequenceFile).keyframes.length, 2)
  await $('#load-sequence').setInputFiles(sequencePath)
  await page.getByText('Sequence loaded. Select a pose or press Play.').waitFor()
  assert.equal(await $('#keyframes li').count(), 2)
  await mode('Duo')
  await $('#capture-pose').click()
  await $('#keyframes button').first().click()
  assert.ok(await $('.dot:visible').first().isDisabled())
  await $('#players button:last-child').click()
  assert.ok(await $('.dot:visible').first().isDisabled(), 'A stays authored while editing B')
  assert.equal(await $('.dot:visible').nth(5).isDisabled(), false)
  await $('#players button:first-child').click()
  await $('#live-controls').click()
  assert.equal(await $('.dot:visible').first().isDisabled(), false)
  await $('#clear-animation').click()
  if (!(await $('#actions').evaluate((detail) => detail.open))) await $('#actions summary').click()
  await $('#sync').click()
  assert.equal(await $('#assist').inputValue(), 'Dance')
  await $('#sync').click()
  assert.equal(await $('#cast-label').innerText(), 'Kathputli + Folk Dancer')
  assert.ok(await $('#drapes').isVisible())
  await mode('Music')
  assert.equal(await $('#character').inputValue(), 'Guitarist')
  await $('#capture-pose').click()
  const guitarSequencePromise = page.waitForEvent('download')
  await $('#save-sequence').click()
  await $('#download-sequence').click()
  const guitarPath = await (await guitarSequencePromise).path()
  await $('#load-sequence').setInputFiles(sequencePath)
  await page.getByText(/This mode uses Guitarist/).waitFor()
  await $('#load-sequence').setInputFiles({
    name: 'unreleased.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...JSON.parse(sequenceFile), character: 'Robot' })),
  })
  await page.getByText(/character not released in this version/).waitFor()
  assert.equal(await $('#character').inputValue(), 'Guitarist')
  assert.equal(await $('#keyframes li').count(), 1)
  await $('#clear-animation').click()
  await $('#load-sequence').setInputFiles(guitarPath)
  await page.getByText('Sequence loaded. Select a pose or press Play.').waitFor()
  assert.equal(await $('#keyframes li').count(), 1)
  assert.equal(await $('#character').inputValue(), 'Guitarist')
  await $('#clear-animation').click()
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
  assert.equal(await page.evaluate(() => window.sounded), 9) // index chord plus quiet downbeat bass
  assert.equal(await $('#chord').inputValue(), 'C')
  await mode('Solo')
  await page.evaluate(() => {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line')
    line.setAttribute('x1', '20')
    line.setAttribute('y1', '20')
    line.setAttribute('x2', '100')
    line.setAttribute('y2', '100')
    line.setAttribute('stroke', '#00ff00')
    line.setAttribute('stroke-width', '24')
    document.querySelector('#threads').append(line)
  })
  await $('#record-video').click()
  assert.match(await $('#recording-status').innerText(), /Recording locally/)
  await page.waitForTimeout(1100)
  const completed = page.waitForFunction(() => !document.querySelector('#download-recording').hidden)
  await $('#record-video').click()
  await completed
  assert.equal(await $('#clean-preview').getAttribute('aria-pressed'), 'false')
  const downloadPromise = page.waitForEvent('download')
  await $('#download-recording').click()
  const download = await downloadPromise
  const media = await readFile(await download.path())
  const decodeRecording = (media, filename) =>
    page.evaluate(
      async ({ content, type }) => {
        const binary = atob(content)
        const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
        const player = document.createElement('video')
        player.muted = true
        player.src = URL.createObjectURL(new Blob([bytes], { type }))
        await new Promise((resolve, reject) => {
          player.onloadedmetadata = resolve
          player.onerror = () => reject(new Error('The exported recording could not be decoded.'))
        })
        await player.play()
        await new Promise((resolve) => player.requestVideoFrameCallback(resolve))
        const canvas = document.createElement('canvas')
        canvas.width = player.videoWidth
        canvas.height = player.videoHeight
        const context = canvas.getContext('2d')
        context.drawImage(player, 0, 0)
        const pixel = context.getImageData(60, 60, 1, 1).data
        const curtain = context.getImageData(
          Math.round(canvas.width * 0.02),
          Math.round(canvas.height * 0.25),
          1,
          1,
        ).data
        const floor = context.getImageData(
          Math.round(canvas.width * 0.5),
          Math.round(canvas.height * 0.9),
          1,
          1,
        ).data
        const image = context.getImageData(0, 0, canvas.width, canvas.height).data
        let visiblePuppet = 0
        for (let i = 0; i < image.length; i += 4)
          if (Math.abs(image[i] - 34) + Math.abs(image[i + 1] - 36) + Math.abs(image[i + 2] - 45) > 40)
            visiblePuppet++
        player.pause()
        URL.revokeObjectURL(player.src)
        return {
          width: player.videoWidth,
          height: player.videoHeight,
          pixel: [...pixel],
          curtain: [...curtain],
          floor: [...floor],
          visiblePuppet,
        }
      },
      {
        content: media.toString('base64'),
        type: filename.endsWith('.mp4') ? 'video/mp4' : 'video/webm',
      },
    )
  const recording = await decodeRecording(media, download.suggestedFilename())
  assert.ok(recording.width > 0 && recording.height > 0)
  assert.ok(recording.visiblePuppet > 100, 'The exported video did not contain the rendered puppet.')
  assert.ok(recording.pixel[1] < 100, 'The exported video included the bright editor thread.')
  // Starting and stopping before a render must release capture and preserve the previous take.
  const savedTake = await $('#download-recording').getAttribute('href')
  await page.evaluate(() => {
    const capture = HTMLCanvasElement.prototype.captureStream
    HTMLCanvasElement.prototype.captureStream = function (...args) {
      const stream = capture.apply(this, args)
      window.lastRecordingTracks = stream.getTracks()
      return stream
    }
    document.querySelector('#record-video').click()
    document.querySelector('#record-video').click()
  })
  await page.getByText(/Recording stopped before the first frame/).waitFor()
  assert.ok(
    await page.evaluate(() => window.lastRecordingTracks.every((track) => track.readyState === 'ended')),
  )
  assert.equal(await $('#download-recording').getAttribute('href'), savedTake)
  assert.ok(await $('#download-recording').isVisible())
  assert.equal(await $('#clean-preview').getAttribute('aria-pressed'), 'false')
  // Clean Duo keeps scenery; leaving the tab finalizes the recording instead of leaving it active.
  await mode('Duo')
  if (!(await $('#actions').evaluate((detail) => detail.open))) await $('#actions summary').click()
  await $('#record-video').click()
  assert.ok(await $('#voice-cue').isDisabled())
  assert.match(await $('#voice-status').innerText(), /Stop recording/)
  await page.waitForTimeout(1100)
  assert.ok(await $('#drapes').isVisible())
  assert.ok(await $('#boards').isVisible())
  assert.ok(await $('#threads').isHidden())
  assert.equal(await $('#download-recording').getAttribute('href'), savedTake)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    delete document.hidden
  })
  await page.waitForFunction(
    (previous) => document.querySelector('#download-recording').getAttribute('href') !== previous,
    savedTake,
  )
  assert.equal(await $('#record-video').innerText(), 'Record video')
  assert.equal(await $('#clean-preview').getAttribute('aria-pressed'), 'false')
  assert.ok(
    await page.evaluate(() => window.lastRecordingTracks.every((track) => track.readyState === 'ended')),
  )
  const theatreDownloadPromise = page.waitForEvent('download')
  await $('#download-recording').click()
  const theatreDownload = await theatreDownloadPromise
  const theatre = await decodeRecording(
    await readFile(await theatreDownload.path()),
    theatreDownload.suggestedFilename(),
  )
  assert.ok(
    theatre.curtain[0] > theatre.curtain[1] + 20,
    'Duo recording should include red side curtains',
  )
  assert.ok(
    theatre.floor[0] > theatre.floor[2] + 55,
    'Duo recording should include the warm wooden stage',
  )
  await mode('Solo')
  await page.context().grantPermissions([])
  await $('#camera').click()
  await page.getByText(/Camera permission denied/).waitFor()
  assert.equal(await page.evaluate(() => window.audio.state), 'closed')
  await mode('Duo')
  await page.context().grantPermissions(['camera'])
  await $('#players button:last-child').click()
  if (!(await $('#advanced').evaluate((d) => d.open))) await $('#advanced > summary').click()
  await $('#assist').selectOption('Dance')
  await $('#players button:first-child').click()
  if (!(await $('#fine-tune').evaluate((d) => d.open))) await $('#fine-tune > summary').click()
  await $('#debug').check()
  await $('#camera').click()
  await page.waitForFunction(() =>
    /Tracking|Show an open hand/.test(document.querySelector('#status').textContent),
  )
  if (fixture) {
    await page.waitForFunction(
      () => document.querySelector('#status').innerText.match(/Tracking/g)?.length === 2,
    )
    await page.waitForFunction(() =>
      document.querySelector('#metrics').textContent.includes('2 raw / 2 usable'),
    )
    if (!(await $('#advanced').evaluate((d) => d.open))) await $('#advanced > summary').click()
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
  assert.equal(await $('.dot:visible').count(), 5)
  assert.ok(await $('#players').isHidden())
  await $('#play button').nth(1).click()
  const beforeCameraTake = await $('#download-recording').getAttribute('href')
  const beforeChunks = await page.evaluate(() => window.recordingChunks)
  await $('#record-video').click()
  // The renderer can start asynchronously on slower software-rendered CI.
  // Wait for a real non-empty encoded chunk, not a guessed wall-clock delay.
  await page
    .waitForFunction((previous) => window.recordingChunks > previous, beforeChunks)
    .catch(async (error) => {
      throw new Error(
        'Camera recording produced no encoded data: ' + (await $('#recording-status').innerText()),
        { cause: error },
      )
    })
  await $('#camera').click()
  await page
    .waitForFunction(
      (previous) => document.querySelector('#download-recording').getAttribute('href') !== previous,
      beforeCameraTake,
    )
    .catch(async (error) => {
      throw new Error(
        'Camera recording did not finalize: ' + (await $('#recording-status').innerText()),
        { cause: error },
      )
    })
  assert.equal(await $('#record-video').innerText(), 'Record video')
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
  expectModelAbort = true
  await page.route('**/hand_landmarker.task', (r) => r.abort())
  await $('#camera').click()
  await page.getByText(/Hand tracking failed/).waitFor()
  await $('#tracking-info').click()
  assert.match(await $('#metrics').innerText(), /main\/model-init|worker\/failure/)
  assert.equal(await $('#tracking-info').getAttribute('aria-expanded'), 'true')
  assert.equal(await page.evaluate(() => document.querySelector('video').srcObject), null)
  await page.unroute('**/hand_landmarker.task')
  expectModelAbort = false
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
    ['OverconstrainedError', 'Selected camera unavailable'],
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
  // Inject deterministic landmark observations into a disposable Chrome
  // page while retaining the real camera session, calibration and renderer.
  await context.close()
  const gestureContext = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    permissions: ['camera'],
  })
  const gesturePage = await gestureContext.newPage()
  const installGestures = () => {
    window.gestureSamples = 0
    window.gestureKind = 'open'
    window.gestureNotes = 0
    window.gestureSources = []
    window.gestureRecordingChunks = 0
    window.gestureRecordingAudioTracks = 0
    const NativeRecorder = window.MediaRecorder
    window.MediaRecorder = class extends NativeRecorder {
      constructor(stream, ...args) {
        super(stream, ...args)
        window.gestureRecordingAudioTracks = stream.getAudioTracks().length
        this.addEventListener('dataavailable', (e) => {
          if (e.data.size) window.gestureRecordingChunks++
        })
      }
    }
    const bufferIds = new WeakMap()
    let nextBufferId = 0
    const createSource = AudioContext.prototype.createBufferSource
    AudioContext.prototype.createBufferSource = function () {
      window.gestureAudio = this
      const source = createSource.call(this)
      const start = source.start,
        stop = source.stop
      let event
      source.start = function (...args) {
        if (source.buffer?.getChannelData(0).some((v) => Math.abs(v) > 0.1)) {
          window.gestureNotes++
          if (!bufferIds.has(source.buffer)) bufferIds.set(source.buffer, ++nextBufferId)
          event = {
            duration: source.buffer.duration,
            loop: source.loop,
            offset: args[1] || 0,
            stops: 0,
            bufferId: bufferIds.get(source.buffer),
          }
          window.gestureSources.push(event)
        }
        return start.apply(this, args)
      }
      source.stop = function (...args) {
        if (event) event.stops++
        return stop.apply(this, args)
      }
      return source
    }
    function landmarks(kind) {
      const points = Array.from({ length: 21 }, () => [0, 0])
      for (let i = 0; i < 4; i++) {
        const x = (i - 1.5) * 31
        points[5 + i * 4] = [x, 92]
        points[6 + i * 4] = [x, 126]
        points[8 + i * 4] = [x * 1.45, 185 - Math.abs(x) * 0.38]
      }
      points[4] = [-103, 73]
      if (kind === 'portraitLow' || kind === 'portraitHorizontal') {
        // Build actual stage-relative close-hand geometry, then undo the same
        // cover projection used by the live video, independent of fake sensor size.
        const stage = document.querySelector('#stage')
        const video = stage.querySelector('video')
        const w = stage.clientWidth,
          h = stage.clientHeight
        const vw = video.videoWidth,
          vh = video.videoHeight
        const ratio = Math.max(w / vw, h / vh)
        return points.map(([x, y]) => {
          const sx = kind === 'portraitLow' ? w * 0.52 + x * w * 0.0025 : w * 0.25 + y * w * 0.0025
          const sy = kind === 'portraitLow' ? h * 0.88 - y * h * 0.0036 : h * 0.48 + x * h * 0.0025
          return { x: 0.5 + (sx - w / 2) / (vw * ratio), y: 0.5 + (sy - h / 2) / (vh * ratio), z: 0 }
        })
      }
      const pitch = kind === 'tiltMedium' ? Math.PI / 6 : kind === 'tiltForward' ? Math.PI * 0.31 : 0
      const output = points.map(([x, y]) => ({
        x: (320 + x) / 640,
        y: 1 - (210 + y * Math.cos(pitch)) / 480,
        z: (y * Math.sin(pitch)) / 640,
      }))
      if (kind === 'thumb') output[4].x += 0.12
      if (kind === 'pinky' || kind === 'wave') output[20].y += 0.16
      if (kind === 'wave') output[16].y += 0.16
      if (kind === 'guitarIndex') output[8].x -= 0.18
      if (kind === 'guitarSide') output[12].x += 0.18
      if (kind === 'guitarRing') output[16].y -= 0.16
      if (kind === 'guitarPinky') output[20].x += 0.18
      if (kind === 'guitarThumb') output[4].y -= 0.16
      if (['soloLeft', 'soloRight', 'soloUp', 'soloDown'].includes(kind)) {
        for (const point of output) {
          if (kind === 'soloLeft') point.x -= 0.09
          if (kind === 'soloRight') point.x += 0.09
          if (kind === 'soloUp') point.y -= 0.09
          if (kind === 'soloDown') point.y += 0.09
        }
      }
      return kind === 'soloLeftHand' ? output.map((p) => ({ ...p, x: 1 - p.x })) : output
    }
    window.Worker = class {
      constructor() {
        setTimeout(() => this.onmessage?.({ data: { ready: true } }), 0)
      }
      postMessage({ image, numHands }) {
        image.close()
        setTimeout(() => {
          if (this.closed) return
          const kind = window.gestureKind
          window.gestureSamples++
          this.onmessage({
            data: {
              numHands,
              hands:
                kind === 'lost'
                  ? []
                  : kind === 'duoOpen'
                    ? [
                        {
                          landmarks: landmarks('open').map((p) => ({
                            ...p,
                            x: 0.28 + (p.x - 0.5) * 0.7,
                          })),
                          label: 'Left',
                          score: 0.99,
                        },
                        {
                          landmarks: landmarks('open').map((p) => ({
                            ...p,
                            x: 0.72 - (p.x - 0.5) * 0.7,
                          })),
                          label: 'Right',
                          score: 0.99,
                        },
                      ]
                    : [
                        {
                          landmarks: landmarks(kind),
                          label: kind === 'soloLeftHand' ? 'Left' : 'Right',
                          score: 0.99,
                        },
                      ],
            },
          })
        }, 0)
      }
      terminate() {
        this.closed = true
      }
    }
  }
  await gesturePage.addInitScript(installGestures)
  const gestureErrors = []
  gesturePage.on('pageerror', (error) => gestureErrors.push(error.message))
  await gesturePage.goto(server.resolvedUrls.local[0] + 'studio.html')
  const g = (q) => gesturePage.locator(q)
  assert.equal(await g('#more-tools').evaluate((details) => details.open), false)
  await g('#more-tools > summary').click()
  await g('#advanced > summary').click()
  const chooseMode = (name) => g('#modes').getByText(name, { exact: true }).click()
  const feed = async (kind, samples = 12) => {
    const count = await gesturePage.evaluate((kind) => {
      window.gestureKind = kind
      return window.gestureSamples
    }, kind)
    await gesturePage.waitForFunction((n) => window.gestureSamples >= n, count + samples)
  }
  // Auto style uses palm pitch, not the mapped fingertip movement.
  await chooseMode('Solo')
  assert.equal(await g('#motion-style-status').innerText(), 'Auto: Classic Wooden Marionette')
  await g('#camera').click()
  const waitSoloResponse = (value) =>
    gesturePage.waitForFunction(
      (value) => document.querySelector('#status').dataset.response === value,
      value,
    )
  await waitSoloResponse('Hi')
  await waitSoloResponse('')
  await feed('open', 12)
  await feed('soloRight', 4)
  await feed('soloLeft', 4)
  await waitSoloResponse('No')
  await waitSoloResponse('')
  await feed('open', 12)
  await feed('soloUp', 4)
  await feed('soloDown', 4)
  await waitSoloResponse('Yes')
  await waitSoloResponse('')
  await feed('open', 14)
  await feed('tiltMedium', 45)
  await gesturePage.getByText('Auto: Natural Swing', { exact: true }).waitFor()
  await feed('tiltForward', 45)
  await gesturePage.getByText('Auto: Loose Ragdoll', { exact: true }).waitFor()
  await feed('open', 45)
  await gesturePage.getByText('Auto: Classic Wooden Marionette', { exact: true }).waitFor()
  await feed('lost', 25)
  await feed('open', 14)
  await gesturePage.getByText('Tracking hand', { exact: true }).waitFor()
  await gesturePage.setViewportSize({ width: 390, height: 844 })
  assert.ok(await gesturePage.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.equal(await g('#character').inputValue(), 'Street Star')
  assert.ok(await g('#specialty').isHidden())
  await feed('portraitLow', 45)
  await gesturePage.getByText('Tracking hand', { exact: true }).waitFor()
  const headGeometry = () =>
    gesturePage.evaluate(() => {
      const h = document.querySelector('#stage').clientHeight
      const lines = [...document.querySelectorAll('#threads line')].slice(0, 5)
      return {
        h,
        head: Number(lines[2].getAttribute('y2')),
        lowestTip: Math.max(...lines.map((line) => Number(line.getAttribute('y1')))),
        opacity: Number(lines[2].style.opacity),
      }
    })
  const upright = await headGeometry()
  assert.ok(
    upright.opacity > 0.9 && upright.head > upright.lowestTip && upright.head < upright.h * 0.88,
    `low wrist puppet remains visible near palm: ${JSON.stringify(upright)}`,
  )
  await feed('portraitHorizontal', 45)
  await gesturePage.getByText('Auto: Loose Ragdoll', { exact: true }).waitFor()
  const horizontal = await headGeometry()
  assert.ok(
    horizontal.opacity > 0.9 && horizontal.head > horizontal.lowestTip + 5,
    `horizontal hand remains freely suspended: ${JSON.stringify(horizontal)}`,
  )
  // A narrow viewport with a desktop pointer still uses desktop Solo.
  await feed('lost', 25)
  await feed('soloLeftHand', 22)
  assert.notEqual(await g('#status').getAttribute('data-response'), 'Dance')
  assert.equal(
    await gesturePage.evaluate(() => window.gestureNotes),
    0,
    'desktop Left never starts pop audio',
  )
  await g('#camera').click()
  // Play by selecting/performing only. Advanced manual sound buttons stay hidden.
  await chooseMode('Music')
  if (await g('#more-tools').evaluate((details) => details.open))
    await g('#more-tools > summary').click()
  assert.ok(await g('#play').isHidden())
  const beforeDrag = await gesturePage.evaluate(() => window.gestureNotes)
  const marker = await g('.dot').nth(1).boundingBox()
  const gestureCdp = await gesturePage.context().newCDPSession(gesturePage)
  const stamp = await gesturePage.evaluate(() => Date.now() / 1000)
  for (const [type, dx, ms] of [
    ['mousePressed', 0, 0],
    ['mouseMoved', 100, 80],
    ['mouseReleased', 100, 90],
  ]) {
    await gestureCdp.send('Input.dispatchMouseEvent', {
      type,
      x: marker.x + marker.width / 2 + dx,
      y: marker.y + marker.height / 2,
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: 1,
      timestamp: stamp + ms / 1000,
    })
  }
  await gestureCdp.detach()
  await gesturePage.waitForFunction(
    (previous) => window.gestureNotes > previous && window.gestureAudio.state === 'running',
    beforeDrag,
  )
  await chooseMode('Solo')
  await g('#camera').click()
  await feed('open', 14)
  await chooseMode('Music')
  await feed('open', 14)
  const beforeLive = await gesturePage.evaluate(() => window.gestureNotes)
  await feed('guitarSide', 12)
  await gesturePage.waitForFunction(
    (previous) => window.gestureNotes > previous && window.gestureAudio.state === 'running',
    beforeLive,
  )
  const afterSide = await gesturePage.evaluate(() => window.gestureNotes)
  await feed('guitarSide', 20)
  assert.equal(await gesturePage.evaluate(() => window.gestureNotes), afterSide)
  await feed('guitarThumb', 12)
  await gesturePage.waitForFunction((previous) => window.gestureNotes > previous, afterSide)
  assert.ok(await g('#play').isHidden())
  await g('#camera').click()
  await chooseMode('Duo')
  assert.equal(await g('#cast-label').innerText(), 'Kathputli + Folk Dancer')
  const beforeDuo = await gesturePage.evaluate(() => window.gestureNotes)
  await gesturePage.waitForTimeout(700)
  assert.equal(
    await gesturePage.evaluate(() => window.gestureNotes),
    beforeDuo,
    'camera-off Duo remains silent',
  )
  await gesturePage.evaluate(() => {
    window.gestureKind = 'duoOpen'
  })
  await g('#camera').click()
  await feed('duoOpen', 20)
  await gesturePage.waitForFunction(
    () => document.querySelector('#status').innerText.match(/Tracking/g)?.length === 2,
  )
  await gesturePage.waitForFunction((previous) => window.gestureNotes > previous, beforeDuo)
  const firstDuo = await gesturePage.evaluate(
    (previous) => window.gestureSources.slice(previous),
    beforeDuo,
  )
  assert.equal(firstDuo.length, 1, 'one actual recording loop, not guitar notes')
  assert.ok(firstDuo[0].loop && Math.abs(firstDuo[0].duration - 7.807) < 0.01)
  assert.ok(firstDuo[0].offset >= 0 && firstDuo[0].offset < 7.807)
  await gesturePage.waitForTimeout(800)
  assert.equal(
    await gesturePage.evaluate(() => window.gestureNotes),
    beforeDuo + 1,
    'steady hands do not create duplicate loop sources',
  )
  // Actual recording attaches the same local audio mix to the captured stream.
  await g('#record-video').click()
  await gesturePage.waitForFunction(() => window.gestureRecordingChunks > 0)
  assert.equal(await gesturePage.evaluate(() => window.gestureRecordingAudioTracks), 1)
  await g('#record-video').click()
  await g('#download-recording').waitFor()
  // Muting stops this source, and unmuting starts a fresh loop at current phase.
  if (!(await g('#more-tools').evaluate((d) => d.open))) await g('#more-tools > summary').click()
  if (!(await g('#sound').evaluate((d) => d.open))) await g('#sound summary').click()
  assert.ok(await g('#volume').isVisible())
  assert.ok(await g('#mute').isVisible())
  await g('#mute').check()
  await feed('duoOpen', 8)
  const muted = await gesturePage.evaluate(() => window.gestureNotes)
  await gesturePage.waitForFunction((previous) => window.gestureSources[previous].stops === 1, beforeDuo)
  await gesturePage.waitForTimeout(700)
  assert.equal(await gesturePage.evaluate(() => window.gestureNotes), muted)
  await g('#mute').uncheck()
  await gesturePage.waitForFunction((previous) => window.gestureNotes > previous, muted)
  const rejoined = await gesturePage.evaluate(() => window.gestureSources.at(-1))
  assert.ok(rejoined.loop && rejoined.offset >= 0 && rejoined.offset < 7.807)
  await feed('lost', 14)
  const afterLoss = await gesturePage.evaluate(() => window.gestureNotes)
  await gesturePage.waitForFunction(() => window.gestureSources.at(-1).stops === 1)
  await gesturePage.waitForTimeout(700)
  assert.equal(
    await gesturePage.evaluate(() => window.gestureNotes),
    afterLoss,
    'tracking loss stops backing',
  )
  await g('#camera').click()
  assert.deepEqual(gestureErrors, [])
  await gestureContext.close()
  // A real mobile-emulated context, not just a narrow desktop browser:
  // make the five finger roles generate actual synthesized sound buffers.
  const phoneContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    permissions: ['camera'],
  })
  const phone = await phoneContext.newPage()
  await phone.addInitScript(installGestures)
  await phone.goto(server.resolvedUrls.local[0] + 'studio.html')
  const pg = (q) => phone.locator(q)
  const phoneFeed = async (kind, samples = 20) => {
    const count = await phone.evaluate((kind) => {
      window.gestureKind = kind
      return window.gestureSamples
    }, kind)
    await phone.waitForFunction((n) => window.gestureSamples >= n, count + samples)
  }
  assert.equal(await pg('#cast-label').innerText(), 'Guitarist', 'phone defaults to Music')
  assert.ok(await pg('#modes').getByText('Duo', { exact: true }).isHidden())
  await pg('#modes').getByText('Music', { exact: true }).click()
  assert.ok(await pg('#play').isHidden())
  assert.ok(await pg('#volume').isHidden())
  assert.ok(await pg('#mute').isHidden())
  assert.ok(await pg('#cast-description').isVisible())
  await pg('#more-tools > summary').click()
  if (!(await pg('#sound').evaluate((d) => d.open))) await pg('#sound summary').click()
  assert.ok(await pg('#volume').isVisible())
  assert.ok(await pg('#mute').isVisible())
  await pg('#more-tools > summary').click()
  await pg('#camera').click()
  await phoneFeed('open')
  await phone.getByText('Tracking hand', { exact: true }).waitFor()
  assert.ok(await pg('#mode-guide').isHidden())
  assert.equal(await phone.evaluate(() => window.gestureNotes), 0, 'open/held hand stays silent')
  const played = []
  for (const kind of ['guitarThumb', 'guitarIndex', 'guitarSide', 'guitarRing', 'guitarPinky']) {
    await phoneFeed('open')
    const before = await phone.evaluate(() => window.gestureNotes)
    await phoneFeed(kind)
    await phone.waitForFunction((n) => window.gestureNotes > n, before)
    const notes = await phone.evaluate((n) => window.gestureSources.slice(n), before)
    played.push(notes.map((n) => n.bufferId))
    const held = await phone.evaluate(() => window.gestureNotes)
    await phoneFeed(kind)
    assert.equal(await phone.evaluate(() => window.gestureNotes), held, kind + ' held silence')
  }
  assert.ok(played[1].length >= 3, 'index stroke sounds multiple strings')
  assert.notEqual(played[0][0], played[4][0], 'thumb and pinky sound different strings')
  assert.ok(new Set(played.flat()).size >= 5, 'actual phone gestures sound different note buffers')
  assert.ok(await pg('#play').isHidden())
  await pg('#camera').click()
  await pg('#modes').getByText('Solo', { exact: true }).click()
  // Physical handedness comes from detector labels, not display mirroring.
  // The right hand responds normally, the left starts exactly one pop loop.
  const phoneResponse = (value) =>
    phone.waitForFunction((value) => document.querySelector('#status').dataset.response === value, value)
  const popSources = () =>
    phone.evaluate(() =>
      window.gestureSources.filter((source) => source.loop && Math.abs(source.duration - 9.6) < 0.01),
    )
  await phone.evaluate(() => (window.gestureKind = 'open'))
  await pg('#camera').click()
  await phoneResponse('Hi')
  assert.equal((await popSources()).length, 0, 'right-hand greeting does not start pop music')
  await phoneResponse('')
  await phoneFeed('lost', 25)
  await phoneFeed('soloLeftHand', 22)
  await phoneResponse('Dance')
  await phone.waitForFunction(() =>
    window.gestureSources.some((s) => s.loop && Math.abs(s.duration - 9.6) < 0.01),
  )
  assert.equal((await popSources()).length, 1)
  await phoneFeed('soloLeftHand', 20)
  assert.equal((await popSources()).length, 1, 'held left palm keeps one audio loop')
  if (!(await pg('#more-tools').evaluate((d) => d.open))) await pg('#more-tools > summary').click()
  if (!(await pg('#sound').evaluate((d) => d.open))) await pg('#sound > summary').click()
  await pg('#mute').check()
  await phoneFeed('soloLeftHand', 8)
  assert.equal((await popSources())[0].stops, 1, 'mute stops pop audio')
  assert.equal(
    await pg('#status').getAttribute('data-response'),
    'Dance',
    'mute does not stop visual dance',
  )
  await pg('#mute').uncheck()
  await phone.waitForFunction(
    () => window.gestureSources.filter((s) => s.loop && Math.abs(s.duration - 9.6) < 0.01).length === 2,
  )
  await phoneFeed('lost', 25)
  await phoneResponse('')
  assert.equal((await popSources())[1].stops, 1, 'loss stops pop loop')
  await phoneFeed('open', 24)
  await phone.waitForFunction(() => document.querySelector('#status').dataset.response !== 'Dance')
  assert.equal((await popSources()).length, 2, 'reacquired right hand cannot restart left dance audio')
  await phoneFeed('lost', 25)
  await phoneFeed('soloLeftHand', 22)
  await phoneResponse('Dance')
  await phone.waitForFunction(
    () => window.gestureSources.filter((s) => s.loop && Math.abs(s.duration - 9.6) < 0.01).length === 3,
  )
  await pg('#modes').getByText('Music', { exact: true }).click()
  await phone.waitForFunction(
    () =>
      window.gestureSources.filter((s) => s.loop && Math.abs(s.duration - 9.6) < 0.01).at(-1).stops ===
      1,
  )
  await pg('#camera').click()
  await pg('#modes').getByText('Solo', { exact: true }).click()
  await phone.setViewportSize({ width: 844, height: 390 })
  assert.equal(await pg('#cast-label').innerText(), 'Street Star', 'rotation preserves chosen Solo mode')
  assert.ok(await pg('#modes').getByText('Duo', { exact: true }).isHidden())
  await phoneContext.close()
  // Use a high-frequency synthetic camera stream to verify actual pixels in
  // the optional hand-focus preview and exported video, never personal video.
  const focusContext = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    permissions: ['camera'],
  })
  const focusPage = await focusContext.newPage()
  await focusPage.addInitScript(installGestures)
  await focusPage.addInitScript(() => {
    // Deliberately hold the synthetic worker during recorder startup. The
    // application must keep the frame blurred until fresh observations return.
    window.focusPause = false
    window.focusRecorderStarts = 0
    const post = window.Worker.prototype.postMessage
    window.Worker.prototype.postMessage = function (message) {
      const dispatch = () => {
        if (this.closed) message.image.close()
        else if (window.focusPause) setTimeout(dispatch, 15)
        else post.call(this, message)
      }
      dispatch()
    }
    const start = MediaRecorder.prototype.start
    MediaRecorder.prototype.start = function (...args) {
      const result = start.apply(this, args)
      window.focusRecorderStarts++
      return result
    }
    navigator.mediaDevices.getUserMedia = async () => {
      const pattern = document.createElement('canvas')
      pattern.width = 640
      pattern.height = 480
      const ctx = pattern.getContext('2d')
      const paint = () => {
        for (let x = 0; x < pattern.width; x += 6) {
          ctx.fillStyle = x % 12 ? '#f4f4f4' : '#080808'
          ctx.fillRect(x, 0, 6, pattern.height)
        }
      }
      paint()
      const stream = pattern.captureStream(30)
      const timer = setInterval(() => {
        if (stream.getVideoTracks()[0].readyState === 'ended') return clearInterval(timer)
        paint()
      }, 33)
      return stream
    }
    window.focusDetail = (canvas, coords) => {
      const x = Math.max(1, Math.round(coords.x * canvas.width) - 24)
      const y = Math.max(1, Math.round(coords.y * canvas.height) - 14)
      const pixels = canvas.getContext('2d').getImageData(x, y, 48, 28).data
      let variation = 0,
        count = 0
      for (let row = 0; row < 28; row++)
        for (let i = 1; i < 48; i++) {
          const p = (row * 48 + i) * 4
          variation += Math.abs(pixels[p] - pixels[p - 4])
          count++
        }
      return variation / count
    }
    window.focusCenter = () => {
      const stage = document.querySelector('#stage')
      const lines = [...document.querySelectorAll('#threads line')].slice(0, 5)
      const xs = lines.map((p) => Number(p.getAttribute('x1')))
      const ys = lines.map((p) => Number(p.getAttribute('y1')))
      return {
        x: (Math.min(...xs) + Math.max(...xs)) / 2 / stage.clientWidth,
        y: (Math.min(...ys) + Math.max(...ys)) / 2 / stage.clientHeight,
      }
    }
  })
  await focusPage.goto(server.resolvedUrls.local[0] + 'studio.html')
  const fg = (q) => focusPage.locator(q)
  assert.ok(await fg('#hand-focus').isHidden(), 'background focus is opt-in Advanced')
  assert.equal(await fg('#hand-focus').isChecked(), false)
  assert.ok(await fg('#hand-focus-camera').isHidden())
  await fg('#more-tools > summary').click()
  await fg('#hand-focus').check()
  await fg('#camera').click()
  const focusFeed = async (kind, samples = 16) => {
    const count = await focusPage.evaluate((kind) => {
      window.gestureKind = kind
      return window.gestureSamples
    }, kind)
    await focusPage.waitForFunction((n) => window.gestureSamples >= n, count + samples)
  }
  await focusFeed('open')
  await focusPage.getByText('Tracking hand', { exact: true }).waitFor()
  await focusFeed('soloRight', 16)
  await fg('#hand-focus-camera').waitFor()
  const previewStats = () =>
    focusPage.evaluate(() => {
      const canvas = document.querySelector('#hand-focus-camera')
      const center = window.focusCenter()
      return {
        center,
        hand: window.focusDetail(canvas, center),
        background: window.focusDetail(canvas, { x: 0.06, y: 0.88 }),
      }
    })
  const firstFocus = await previewStats()
  assert.ok(
    firstFocus.hand > 8 && firstFocus.hand > firstFocus.background * 2,
    'tracked region retains stripe detail while background softens: ' + JSON.stringify(firstFocus),
  )
  await fg('#advanced > summary').click()
  await fg('#fine-tune > summary').click()
  await fg('#mirror').click()
  await focusFeed('soloRight', 12)
  const mirroredFocus = await previewStats()
  assert.ok(
    Math.abs(firstFocus.center.x + mirroredFocus.center.x - 1) < 0.04,
    'focus region follows display mirroring',
  )
  assert.ok(mirroredFocus.hand > 8 && mirroredFocus.hand > mirroredFocus.background * 2)
  // Establish the unfiltered stripe detail independently of the blurred
  // preview/export. All decoded background samples must stay well below it.
  const rawDetail = await focusPage.evaluate((center) => {
    const video = document.querySelector('#stage video')
    const preview = document.querySelector('#hand-focus-camera')
    const raw = document.createElement('canvas')
    raw.width = preview.width
    raw.height = preview.height
    const scale = Math.max(raw.width / video.videoWidth, raw.height / video.videoHeight)
    const sw = raw.width / scale,
      sh = raw.height / scale
    const ctx = raw.getContext('2d')
    ctx.translate(raw.width, 0)
    ctx.scale(-1, 1)
    ctx.drawImage(
      video,
      (video.videoWidth - sw) / 2,
      (video.videoHeight - sh) / 2,
      sw,
      sh,
      0,
      0,
      raw.width,
      raw.height,
    )
    return {
      hand: window.focusDetail(raw, center),
      background: window.focusDetail(raw, { x: 0.06, y: 0.88 }),
    }
  }, mirroredFocus.center)
  assert.ok(rawDetail.hand > 15 && rawDetail.background > 15, 'synthetic raw stripe baseline is sharp')
  const backgroundLimit = rawDetail.background * 0.4

  // Sample the real decoded recording during playback, not just the first
  // encoded frame. A stale observation must fail closed (fully blurred), so a
  // safe startup frame may be soft even though the next live frame is sharp.
  const readFocusRecording = async (center, recover = false) => {
    const started = await focusPage.evaluate(() => window.focusRecorderStarts)
    const previous = await focusPage.evaluate(() => window.gestureRecordingChunks)
    await fg('#record-video').click()
    await focusPage.waitForFunction((n) => window.focusRecorderStarts > n, started)
    if (recover) {
      await focusPage.evaluate(() => (window.focusPause = false))
      await focusFeed('soloRight', 16)
      await focusPage.waitForFunction((center) => {
        const canvas = document.querySelector('#hand-focus-camera')
        const hand = window.focusDetail(canvas, center)
        const background = window.focusDetail(canvas, { x: 0.06, y: 0.88 })
        return hand > 8 && hand > background * 2
      }, center)
    }
    // Wait for actual encoded data after fresh observations, rather than a
    // fixed sleep or a startup chunk that might contain only blurred frames.
    const chunk = await focusPage.evaluate(() => window.gestureRecordingChunks)
    await focusPage.waitForFunction((n) => window.gestureRecordingChunks > n, Math.max(chunk, previous))
    const prior = await fg('#download-recording').getAttribute('href')
    await fg('#record-video').click()
    await focusPage.waitForFunction((href) => {
      const link = document.querySelector('#download-recording')
      return !link.hidden && link.getAttribute('href') !== href
    }, prior)
    return focusPage.evaluate(async (center) => {
      const player = document.createElement('video')
      player.muted = true
      player.src = document.querySelector('#download-recording').href
      await new Promise((resolve, reject) => {
        player.onloadedmetadata = resolve
        player.onerror = reject
      })
      const canvas = document.createElement('canvas')
      canvas.width = player.videoWidth
      canvas.height = player.videoHeight
      const ctx = canvas.getContext('2d')
      const frames = []
      let callback = 0,
        deadline
      try {
        await new Promise((resolve, reject) => {
          deadline = setTimeout(
            () => reject(Error('Recorded focus video did not finish playback')),
            20000,
          )
          player.onended = resolve
          player.onerror = reject
          const sample = (_now, metadata) => {
            ctx.drawImage(player, 0, 0)
            frames.push({
              time: metadata.mediaTime,
              hand: window.focusDetail(canvas, center),
              background: window.focusDetail(canvas, { x: 0.06, y: 0.88 }),
            })
            callback = player.requestVideoFrameCallback(sample)
          }
          callback = player.requestVideoFrameCallback(sample)
          player.play().catch(reject)
        })
      } finally {
        clearTimeout(deadline)
        player.cancelVideoFrameCallback(callback)
        player.pause()
      }
      return frames
    }, center)
  }
  // Force the condition observed on slow CI: a calibrated hand was present in
  // the preview, but a delayed frame invalidates the region before recording.
  // The startup must be softened; recovery must restore focused detail.
  await focusPage.evaluate(() => (window.focusPause = true))
  await focusPage.waitForFunction(
    (center) => window.focusDetail(document.querySelector('#hand-focus-camera'), center) < 6,
    mirroredFocus.center,
  )
  const exportedFocus = await readFocusRecording(mirroredFocus.center, true)
  assert.ok(exportedFocus.length >= 3, 'recording contains multiple decoded frames')
  assert.ok(
    exportedFocus.every((frame) => frame.background < backgroundLimit),
    'focused export must never reveal the raw background: ' +
      JSON.stringify({ rawDetail, frames: exportedFocus }),
  )
  const sharpFrames = exportedFocus.filter(
    (frame) => frame.hand > 6 && frame.hand > frame.background * 2,
  )
  assert.ok(
    sharpFrames.length >= 2,
    'export retains focused detail across fresh frames: ' + JSON.stringify(exportedFocus),
  )
  const sharpDetail = Math.max(...sharpFrames.map((frame) => frame.hand))
  await focusFeed('lost', 25)
  const lossDetail = await focusPage.evaluate(
    (center) => window.focusDetail(document.querySelector('#hand-focus-camera'), center),
    mirroredFocus.center,
  )
  assert.ok(lossDetail < mirroredFocus.hand * 0.4, 'hand loss softens the former hand region')
  const exportedLoss = await readFocusRecording(mirroredFocus.center)
  assert.ok(exportedLoss.length >= 3, 'loss recording contains multiple decoded frames')
  assert.ok(
    exportedLoss.every(
      (frame) =>
        frame.hand < Math.min(sharpDetail * 0.6, rawDetail.hand * 0.4) &&
        frame.background < backgroundLimit,
    ),
    'export after loss must contain no stale sharp region or raw background: ' +
      JSON.stringify(exportedLoss),
  )
  await fg('#hand-focus').uncheck()
  assert.ok(await fg('#hand-focus-camera').isHidden())
  await fg('#camera').click()
  await focusContext.close()
  console.log('Browser checks passed')
} finally {
  await browser?.close()
  await server.close()
}

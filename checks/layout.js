import { preview } from 'vite'
import { chromium, firefox, webkit } from 'playwright'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const axe = readFileSync('node_modules/axe-core/axe.min.js', 'utf8')
const violations = []
const screens = process.env.SCREENSHOTS
async function check(type) {
  const chrome = type === chromium
  const browser = await type.launch(
    chrome
      ? {
          channel: process.env.PUPPET_BROWSER || 'chrome',
          args: ['--enable-unsafe-swiftshader', '--use-fake-device-for-media-stream'],
        }
      : {},
  )
  try {
    const p = await browser.newPage({ viewport: { width: 1366, height: 768 }, colorScheme: 'light' })
    p.setDefaultTimeout(20000)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    const $ = (q) => p.locator(q)
    async function inspect(label, audit = true) {
      await p.evaluate(() => document.fonts.ready)
      await p.waitForTimeout(420)
      assert.ok(
        await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        label + ' overflow',
      )
      if (!chrome) return
      if (screens) await p.screenshot({ path: 'docs/screens/' + label + '.jpg', quality: 88 })
      if (!audit) return
      await p.evaluate(axe)
      const issues = await p.evaluate(async () =>
        (
          await window.axe.run({
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
          })
        ).violations.map((v) => [v.id, v.nodes.slice(0, 3).map((n) => [n.target, n.failureSummary])]),
      )
      if (issues.length) violations.push([label, issues])
    }
    await p.goto(server.resolvedUrls.local[0])
    await inspect('landing-light')
    assert.deepEqual(await $('.demo-points h3').allTextContents(), ['Solo', 'Music', 'Duo', 'Circus'])
    assert.match(await $('.demo-intro').innerText(), /AI-generated concept preview/)
    assert.match(await $('.demo-workflow').innerText(), /without a camera.*locally/)
    const lightPalette = await p.evaluate(() => ({
      page: getComputedStyle(document.documentElement).backgroundColor,
      surface: getComputedStyle(document.querySelector('#demo')).backgroundColor,
      text: getComputedStyle(document.querySelector('.copy p')).color,
      heading: getComputedStyle(document.querySelector('h1')).fontFamily,
    }))
    assert.notEqual(
      lightPalette.page,
      lightPalette.surface,
      'light background and walkthrough surface must differ',
    )
    function luminance(color) {
      const channels = color
        .match(/\d+(?:\.\d+)?/g)
        .slice(0, 3)
        .map(Number)
      const linear = channels.map((n) => {
        const x = n / 255
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
      })
      return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
    }
    const contrast = (a, b) => {
      const x = luminance(a),
        y = luminance(b)
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
    }
    assert.ok(contrast(lightPalette.text, lightPalette.page) >= 4.5)
    assert.ok(contrast(lightPalette.text, lightPalette.surface) >= 4.5)
    const compactPrivacy = async () => {
      const details = await $('#privacy').boundingBox()
      const footer = await $('footer').boundingBox()
      assert.ok(footer.y - (details.y + details.height) <= 8, 'privacy footer gap exceeds 8px')
    }
    await compactPrivacy()
    const footerLinks = await $('.footer-links a').allTextContents()
    assert.deepEqual(footerLinks, ['Launch Studio ↗', 'Contact me ↗', 'GitHub ↗'])
    assert.equal(await $('video').count(), 1)
    assert.equal(await $('footer a[href="http://lakshya02.in"]').innerText(), 'Contact me ↗')
    assert.equal(await $('video').getAttribute('controls'), null)
    assert.equal(await $('video').getAttribute('muted'), null)
    assert.equal(await $('video').getAttribute('loop'), null)
    assert.equal(await $('video').getAttribute('autoplay'), null)
    assert.equal(await $('video').getAttribute('poster'), null)
    assert.equal(await $('details').count(), 1)
    assert.equal(await $('#actor').innerText(), 'Street Star')
    const figureBox = await $('figure').boundingBox()
    const copyBox = await $('.copy').boundingBox()
    const demoBox = await $('#demo').boundingBox()
    const demoVideoBox = await $('video').boundingBox()
    const demoCopyBox = await $('.demo-copy').boundingBox()
    assert.ok(
      copyBox.x + copyBox.width < figureBox.x,
      'character preview should appear right of intro copy',
    )
    assert.ok(
      demoBox.y >= (await p.evaluate(() => innerHeight)) - 2,
      'demo video should begin below the initial desktop viewport',
    )
    assert.ok(
      demoVideoBox.x + demoVideoBox.width < demoCopyBox.x,
      'demo video should appear left of the walkthrough copy',
    )
    await $('video').scrollIntoViewIfNeeded()
    await p.waitForFunction(() => !document.querySelector('#demo-video').paused)
    const media = await $('video').evaluate((video) => ({
      width: video.videoWidth,
      height: video.videoHeight,
      path: new URL(video.currentSrc).pathname,
    }))
    assert.equal(media.path, '/demo.mp4')
    assert.ok(media.width > 0 && media.height > 0)
    assert.ok(Math.abs(media.width / media.height - 16 / 9) < 0.02)
    // Windows WebKit can report the initially scaled decoder size, not encoded pixels.
    // Verify exact encoded dimensions on engines that report them, and landscape playback on all.
    if (type !== webkit) assert.deepEqual([media.width, media.height], [1280, 720])
    assert.equal(await $('#demo-sound, #demo-toggle, .demo-controls').count(), 0)
    assert.equal(await $('#demo-playback').count(), 1)
    assert.equal(await $('video').evaluate((video) => video.volume), 0.5)
    // A real site interaction must enable audio even when autoplay was blocked.
    await $('#demo-title').click()
    await p.waitForFunction(() => !document.querySelector('#demo-video').muted)
    // The unobtrusive keyboard controls still allow stopping sound and motion.
    await $('video').focus()
    await p.keyboard.press('m')
    await p.waitForFunction(() => document.querySelector('#demo-video').muted)
    await p.keyboard.press('m')
    await p.waitForFunction(() => !document.querySelector('#demo-video').muted)
    await $('#demo-playback').click()
    await p.waitForFunction(() => document.querySelector('#demo-video').paused)
    await $('#demo-playback').click()
    await p.waitForFunction(() => !document.querySelector('#demo-video').paused)
    await p.evaluate(() => window.scrollTo(0, 0))
    await p.waitForFunction(() => document.querySelector('#demo-video').paused)
    await $('video').scrollIntoViewIfNeeded()
    await p.waitForFunction(() => !document.querySelector('#demo-video').paused)
    // Respect reduced-motion preference but permit an explicit play request.
    await p.emulateMedia({ reducedMotion: 'reduce' })
    await p.waitForFunction(() => document.querySelector('#demo-video').paused)
    await $('video').focus()
    await p.keyboard.press('Space')
    await p.waitForFunction(() => !document.querySelector('#demo-video').paused)
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    await $('video').evaluate((video) => {
      video.currentTime = video.duration - 0.03
    })
    await p.waitForFunction(() => document.querySelector('#demo-video').ended)
    await p.getByLabel('Replay video').waitFor()
    await $('#demo-title').click()
    assert.equal(await $('video').evaluate((video) => video.ended), true)
    await $('#demo-playback').click()
    await p.waitForFunction(() => !document.querySelector('#demo-video').paused)
    await p.getByLabel('Next character').click()
    await p.getByText('Kathputli', { exact: true }).waitFor()
    await p.getByLabel('Previous character').click()
    await p.getByText('Street Star', { exact: true }).waitFor()
    await $('#privacy summary').click()
    assert.equal(await $('#privacy').getAttribute('open'), '')
    await $('#privacy summary').click()
    await $('#theme').click()
    await inspect('landing-dark')
    const darkPalette = await p.evaluate(() => ({
      page: getComputedStyle(document.documentElement).backgroundColor,
      heading: getComputedStyle(document.querySelector('h1')).fontFamily,
    }))
    assert.equal(darkPalette.page, 'rgb(0, 0, 0)', 'dark background must remain black')
    assert.equal(darkPalette.heading, lightPalette.heading)
    await p.setViewportSize({ width: 390, height: 844 })
    await inspect('landing-mobile')
    assert.equal(
      await $('.demo-points').evaluate(
        (el) => getComputedStyle(el).gridTemplateColumns.split(' ').length,
      ),
      1,
    )
    await compactPrivacy()
    const mobileCopyBox = await $('.copy').boundingBox()
    const mobileFigureBox = await $('figure').boundingBox()
    const mobileDemoBox = await $('#demo').boundingBox()
    const mobileDemoVideoBox = await $('video').boundingBox()
    const mobileDemoCopyBox = await $('.demo-copy').boundingBox()
    assert.ok(
      mobileCopyBox.y < mobileFigureBox.y,
      'mobile layout should stack the text before the model',
    )
    assert.ok(mobileDemoBox.y > mobileFigureBox.y, 'mobile demo should follow the hero model')
    assert.ok(
      mobileDemoVideoBox.y < mobileDemoCopyBox.y,
      'mobile demo should stack the video before its walkthrough copy',
    )
    await $('#launch').focus()
    await p.keyboard.press('Enter')
    await p.waitForURL('**/studio.html')
    await p.waitForFunction(
      () => document.querySelector('.dot')?.style.left || document.querySelector('#camera').disabled,
    )
    assert.equal(await $('#theme').getAttribute('aria-pressed'), 'true')
    if (await $('#camera').isDisabled()) {
      assert.match(await $('#notice').innerText(), /WebGL/)
      console.log(type.name(), 'landing + WebGL unavailable fallback')
      assert.deepEqual(errors, [])
      return
    }
    async function studioControlLayout() {
      const hint = await $('#hint').boundingBox()
      const clean = await $('#clean-preview').boundingBox()
      const tools = await $('#stage-tools').boundingBox()
      assert.ok(hint && clean && tools, 'rehearsal guidance and preview actions stay visible')
      assert.ok(hint.y + hint.height <= clean.y, 'rehearsal guidance must not overlap controls')
      assert.ok(hint.x >= tools.x && hint.x + hint.width <= tools.x + tools.width)
      const emptyStatus = await $('#recording-status').boundingBox()
      assert.ok(emptyStatus.width <= 1 && emptyStatus.height <= 1, 'empty live region consumes no space')
      const fields = await p.evaluate(() =>
        ['#character', '#assist', '#preset'].map(
          (id) => document.querySelector(id).getBoundingClientRect().x,
        ),
      )
      assert.ok(Math.max(...fields) - Math.min(...fields) < 2, 'primary dropdowns should align')
    }
    await inspect('studio-mobile')
    await studioControlLayout()
    await p.setViewportSize({ width: 844, height: 390 })
    await inspect('landscape', false)
    await p.setViewportSize({ width: 1366, height: 768 })
    await inspect('solo-dark')
    await $('#theme').click()
    await inspect('solo-light')
    await studioControlLayout()
    await $('#advanced summary').click()
    assert.equal(await p.evaluate(() => localStorage.getItem('theme')), 'light')
    await $('#help').focus()
    await p.keyboard.press('Enter')
    await $('dialog').waitFor()
    await p.keyboard.press('Escape')
    await $('dialog').waitFor({ state: 'hidden' })
    await $('#expand').click()
    await p.keyboard.press('Escape')
    assert.equal(await $('.expanded').count(), 0)
    // A touch user must be able to exit expanded clean preview directly.
    await $('#expand').click()
    await $('#clean-preview').click()
    assert.ok(await $('#expand').isVisible())
    assert.equal(await $('#expand').getAttribute('aria-label'), 'Exit expanded stage')
    await $('#expand').click()
    assert.equal(await $('.expanded').count(), 0)
    assert.ok(await $('#expand').isHidden())
    // Clean preview must not conceal an actionable error banner.
    await p.evaluate(() => {
      const notice = document.querySelector('#notice')
      notice.textContent = 'Camera permission denied'
      notice.hidden = false
    })
    assert.ok(await $('#notice').isVisible())
    await p.evaluate(() => {
      const notice = document.querySelector('#notice')
      notice.textContent = ''
      notice.hidden = true
    })
    await $('#clean-preview').click()
    const dot = $('.dot').first()
    const x = await dot.evaluate((b) => b.style.left)
    await dot.press('ArrowRight')
    await p.waitForFunction((x) => document.querySelector('.dot').style.left !== x, x)
    for (const name of ['Kathputli', 'Folk Dancer', 'Robot', 'Jester', 'Street Star'])
      await $('#character').selectOption(name)
    for (const quality of ['Performance', 'High Quality', 'Auto'])
      await $('#quality').selectOption(quality)
    await p.evaluate(() => {
      for (let i = 0; i < 16; i++) document.querySelectorAll('#modes button')[i % 4].click()
    })
    await $('#advanced summary').click()
    await $('#reset').click()
    for (const name of ['Duo', 'Circus', 'Music']) {
      if (name === 'Circus') await $('#theme').click()
      await $('#modes').getByText(name, { exact: true }).click()
      assert.equal(await $('#character').isDisabled(), name === 'Music')
      assert.equal(await $('#theatre').isVisible(), name === 'Circus')
      assert.equal(await $('#stage.theatre').count(), name === 'Circus' ? 1 : 0)
      await inspect(name.toLowerCase())
      const glass = () =>
        $('#stage-tools').evaluate((el) => getComputedStyle(el).backdropFilter || 'none')
      const supportsGlass = await p.evaluate(
        () =>
          CSS.supports('backdrop-filter', 'blur(10px)') &&
          !matchMedia('(prefers-reduced-transparency: reduce)').matches,
      )
      if (name === 'Circus') {
        if (supportsGlass) assert.match(await glass(), /blur\(12px\)/)
        assert.ok((await $('#drapes').isVisible()) && (await $('#boards').isVisible()))
        await $('#clean-preview').click()
        assert.equal(await glass(), 'none')
        assert.ok((await $('#drapes').isVisible()) && (await $('#boards').isVisible()))
        await $('#clean-preview').click()
        await $('#theme').click()
        await inspect('circus-light')
        await p.setViewportSize({ width: 390, height: 844 })
        await inspect('circus-mobile')
        if (supportsGlass) assert.match(await glass(), /blur\(8px\)/)
        await p.setViewportSize({ width: 1366, height: 768 })
        await $('#theme').click()
      } else assert.equal(await glass(), 'none')
    }
    if (chrome) {
      await p.context().grantPermissions([])
      await $('#camera').click()
      await p.getByText(/permission denied/).waitFor()
      await inspect('permission', false)
      await $('#model').setInputFiles({
        name: 'bad.glb',
        mimeType: 'model/gltf-binary',
        buffer: Buffer.from('invalid'),
      })
      await p.getByText(/Choose a self-contained/).waitFor()
      await inspect('import-error', false)
      await p.evaluate(() => {
        window.loss = document
          .querySelector('canvas')
          .getContext('webgl2')
          .getExtension('WEBGL_lose_context')
        window.loss.loseContext()
      })
      await p.getByText(/Graphics interrupted/).waitFor()
      await p.evaluate(() => window.loss.restoreContext())
      await p.waitForFunction(() => !document.querySelector('#camera').disabled)
    }
    assert.deepEqual(errors, [])
    console.log(type.name(), browser.version(), 'interactive preview passed')
  } finally {
    await browser.close()
  }
}
try {
  for (const type of [chromium, firefox, webkit]) await check(type)
  assert.deepEqual(violations, [])
} finally {
  console.log(JSON.stringify(violations))
  await server.close()
}

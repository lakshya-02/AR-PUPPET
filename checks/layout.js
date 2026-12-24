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
    // Freeze the automatic carousel while asserting and exercising its initial cast.
    await p.emulateMedia({ reducedMotion: 'reduce' })
    await p.goto(server.resolvedUrls.local[0])
    await inspect('landing-light')
    assert.deepEqual(await $('.demo-points h3').allTextContents(), [
      'Music',
      'Solo',
      'Duo Tablet & desktop',
      'Robot Upcoming',
    ])
    assert.equal(await $('.mode-upcoming').innerText(), 'Upcoming')
    assert.equal(await $('.mode-device').innerText(), 'Tablet & desktop')
    assert.match(await $('.demo-points li').last().innerText(), /Planned:/)
    await p.getByRole('heading', { name: 'Four ways to play', exact: true }).waitFor()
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
      const demo = await $('#demo').boundingBox()
      const footerGap = footer.y - (details.y + details.height)
      const privacyGap = details.y - (demo.y + demo.height)
      assert.ok(footerGap >= 14 && footerGap <= 24, 'privacy footer needs a compact gap')
      assert.ok(privacyGap >= 16 && privacyGap <= 28, 'privacy needs breathing room below modes')
      const headings = await p.evaluate(() =>
        ['#demo h2', '#privacy h2'].map((selector) => {
          const style = getComputedStyle(document.querySelector(selector))
          return [style.fontFamily, style.fontStyle]
        }),
      )
      assert.deepEqual(headings[0], headings[1])
      assert.equal(headings[0][1], 'italic')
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
    await p.getByLabel('Next character').click()
    await p.getByText('Kathputli', { exact: true }).waitFor()
    await p.getByLabel('Previous character').click()
    await p.getByText('Street Star', { exact: true }).waitFor()
    await p.getByLabel('Previous character').click()
    await p.getByText('Guitarist', { exact: true }).waitFor()
    assert.equal(await $('#counter').innerText(), '04 / 04')
    await p.getByLabel('Next character').click()
    await p.getByText('Street Star', { exact: true }).waitFor()
    await p.emulateMedia({ reducedMotion: 'no-preference' })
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
      demoCopyBox.x - (demoVideoBox.x + demoVideoBox.width) >= 32,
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
    // Real title glyphs must remain opaque independently of the glint layer,
    // with all italic punctuation visible even on narrow phone viewports.
    for (const width of [320, 360, 390]) {
      await p.setViewportSize({ width, height: 844 })
      const title = await p.evaluate(() => {
        const parts = [...document.querySelectorAll('#intro-title .title-base')]
        return {
          text: parts.map((part) => part.textContent).join(' '),
          opaque: parts.every(
            (part) => getComputedStyle(part).webkitTextFillColor !== 'rgba(0, 0, 0, 0)',
          ),
          contained: parts.every((part) => {
            const range = document.createRange()
            range.selectNodeContents(part)
            return [...range.getClientRects()].every((r) => r.left >= 0 && r.right <= innerWidth)
          }),
        }
      })
      assert.equal(title.text, 'What is Puppet Studio?')
      assert.ok(title.opaque && title.contained, `hero title clips at ${width}px`)
      await p.getByRole('heading', { name: 'What is Puppet Studio?', exact: true }).waitFor()
    }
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
      const outside = await $('#stage-tools').evaluate(
        (tools) => tools.parentElement.id === 'mobile-stage-tools',
      )
      if (outside) {
        const stageBox = await $('#stage').boundingBox()
        assert.ok(tools.y >= stageBox.y + stageBox.height, 'portrait controls must not cover the puppet')
        assert.ok(hint.y + hint.height <= clean.y || hint.x + hint.width <= clean.x)
      } else assert.ok(hint.y + hint.height <= clean.y, 'rehearsal guidance must not overlap controls')
      assert.ok(hint.x >= tools.x && hint.x + hint.width <= tools.x + tools.width)
      const emptyStatus = await $('#recording-status').boundingBox()
      assert.ok(emptyStatus.width <= 1 && emptyStatus.height <= 1, 'empty live region consumes no space')
      assert.ok(await $('#cast-label').isVisible())
      assert.ok(await $('#character').isHidden())
      assert.deepEqual(await $('#modes button').allTextContents(), ['Music', 'Solo', 'Duo'])
      assert.ok(await $('#reset').isHidden())
      assert.ok(await $('#cast-description').isVisible())
      assert.ok(await $('#play').isHidden())
      assert.ok(await $('#specialty').isHidden())
      assert.ok(await $('#players').isHidden())
      assert.ok(await $('#intro').isHidden())
      assert.ok(await $('#motion-style-status').isHidden())
      assert.ok(await $('#assist').isHidden())
      assert.ok(await $('#volume').isHidden())
      assert.ok(await $('#mute').isHidden())
      assert.ok(await $('#mode-guide').isVisible())
      assert.ok(await $('#preset').isHidden())
      assert.ok(await $('#calibrate').isHidden())
      assert.ok(await $('#more-tools > summary').isVisible())
      assert.ok(await $('#animation summary').isHidden())
      assert.ok(await $('#advanced > summary').isHidden())
    }
    assert.equal(await $('#cast-label').innerText(), 'Guitarist')
    assert.equal(await $('#modes button[aria-pressed="true"]').innerText(), 'Music')
    await $('#modes').getByText('Solo', { exact: true }).click()
    await inspect('studio-mobile')
    await studioControlLayout()
    await p.setViewportSize({ width: 844, height: 390 })
    await inspect('landscape', false)
    await p.setViewportSize({ width: 1366, height: 768 })
    await inspect('solo-dark')
    await $('#theme').click()
    await inspect('solo-light')
    await studioControlLayout()
    await $('#more-tools > summary').click()
    assert.ok(await $('#reset').isVisible())
    assert.ok(await $('#intro a').isVisible())
    assert.equal(await $('#intro a').getAttribute('href'), '/#privacy')
    assert.ok(await $('#animation summary').isVisible())
    await $('#advanced > summary').click()
    assert.ok(await $('#assist').isVisible())
    assert.ok(await $('#motion-style-status').isVisible())
    assert.ok(await $('#preset').isVisible())
    assert.equal(await $('#preset').inputValue(), 'Auto')
    assert.deepEqual(await $('#preset option:not([hidden])').allTextContents(), [
      'Auto',
      'Classic Wooden Marionette',
      'Natural Swing',
      'Loose Ragdoll',
    ])
    await $('#preset').selectOption('Natural Swing')
    assert.match(await $('#motion-style-status').innerText(), /Manual: Natural Swing/)
    await $('#preset').selectOption('Auto')
    assert.match(await $('#motion-style-status').innerText(), /Auto: Classic/)
    assert.ok(await $('#quality').isHidden())
    await $('#fine-tune > summary').click()
    const fields = await p.evaluate(() =>
      ['#preset', '#quality'].map((id) => document.querySelector(id).getBoundingClientRect().x),
    )
    assert.ok(
      Math.max(...fields) - Math.min(...fields) < 2,
      'advanced dropdowns should align: ' + fields.join(', '),
    )
    assert.equal(await p.evaluate(() => localStorage.getItem('theme')), 'light')
    await $('#help').focus()
    await p.keyboard.press('Enter')
    await $('dialog').waitFor()
    assert.equal(await $('#instructions ol > li').count(), 4)
    assert.ok((await $('#instructions').innerText()).trim().split(/\s+/).length <= 100)
    assert.match(await $('#instructions').innerText(), /optional offline English voice/)
    await inspect('studio-quick-guide')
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
    for (const quality of ['Performance', 'High Quality', 'Auto'])
      await $('#quality').selectOption(quality)
    await p.evaluate(() => {
      for (let i = 0; i < 15; i++) document.querySelectorAll('#modes button')[i % 3].click()
    })
    await $('#fine-tune > summary').click()
    await $('#advanced > summary').click()
    await $('#reset').click()
    for (const name of ['Duo', 'Music', 'Solo']) {
      if (name === 'Duo') await $('#theme').click()
      await $('#modes').getByText(name, { exact: true }).click()
      assert.ok(await $('#character').isHidden())
      assert.ok(await $('#character').isDisabled())
      assert.equal(
        await $('#cast-label').innerText(),
        { Duo: 'Kathputli + Folk Dancer', Music: 'Guitarist', Solo: 'Street Star' }[name],
      )
      assert.equal(await $('#theatre').isVisible(), name === 'Duo')
      assert.equal(await $('#stage.theatre').count(), name === 'Duo' ? 1 : 0)
      assert.equal(await $('#guitar').isVisible(), name === 'Music')
      assert.ok(await $('#reset').isVisible())
      assert.equal(await $('#advanced-motion-slot').locator('#assist').count(), 1)
      assert.equal(await $('#advanced-audio-slot').locator('#volume').count(), 1)
      assert.ok(await $('#cast-description').isVisible())
      assert.ok(await $('#chord').isHidden())
      await $('#advanced > summary').click()
      assert.ok(await $('#import').isHidden())
      assert.ok(await $('#quality').isHidden())
      await $('#fine-tune > summary').click()
      assert.equal(await $('#guitar-tuning').isVisible(), name === 'Music')
      if (name === 'Music') {
        assert.ok(await $('#chord').isVisible())
        assert.ok(await $('#autoChord').isVisible())
        assert.ok(await $('#strumGain').isVisible())
        assert.ok(await $('#play').isVisible())
      }
      await $('#fine-tune > summary').click()
      await $('#advanced > summary').click()
      await inspect(name.toLowerCase())
      const glass = () =>
        $('#stage-tools').evaluate((el) => getComputedStyle(el).backdropFilter || 'none')
      const supportsGlass = await p.evaluate(
        () =>
          CSS.supports('backdrop-filter', 'blur(10px)') &&
          !matchMedia('(prefers-reduced-transparency: reduce)').matches,
      )
      if (name === 'Duo') {
        if (supportsGlass) assert.match(await glass(), /blur\(12px\)/)
        assert.ok((await $('#drapes').isVisible()) && (await $('#boards').isVisible()))
        await $('#clean-preview').click()
        assert.ok(await $('#mode-guide').isHidden())
        assert.equal(await glass(), 'none')
        assert.ok((await $('#drapes').isVisible()) && (await $('#boards').isVisible()))
        await $('#clean-preview').click()
        await $('#theme').click()
        await inspect('duo-light')
        await p.setViewportSize({ width: 390, height: 844 })
        await inspect('duo-mobile')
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
      assert.ok(await $('#import').isHidden())
      await p.evaluate(() => {
        window.loss = document
          .querySelector('#overlay canvas')
          .getContext('webgl2')
          .getExtension('WEBGL_lose_context')
        window.loss.loseContext()
      })
      await p.getByText(/Graphics interrupted/).waitFor()
      await p.evaluate(() => window.loss.restoreContext())
      await p.waitForFunction(() => !document.querySelector('#camera').disabled)
    }
    if (chrome) {
      // CSS viewport width alone must not hide Duo on a narrow desktop window.
      const profiles = [
        {
          phone: true,
          viewport: { width: 390, height: 844 },
          screen: { width: 390, height: 844 },
          isMobile: true,
          hasTouch: true,
        },
        {
          phone: false,
          viewport: { width: 768, height: 1024 },
          screen: { width: 768, height: 1024 },
          isMobile: true,
          hasTouch: true,
        },
        {
          phone: false,
          viewport: { width: 390, height: 844 },
          screen: { width: 1366, height: 768 },
          isMobile: false,
          hasTouch: false,
        },
      ]
      for (const { phone, ...options } of profiles) {
        const device = await browser.newPage(options)
        try {
          await device.goto(new URL('studio.html', server.resolvedUrls.local[0]).href)
          const modes = device.locator('#modes button:visible')
          await device.locator('#cast-label').waitFor()
          await device.waitForFunction(() => document.querySelector('.dot')?.style.left)
          assert.deepEqual(
            await modes.allTextContents(),
            phone ? ['Music', 'Solo'] : ['Music', 'Solo', 'Duo'],
          )
          assert.equal(await device.locator('#modes button[aria-pressed="true"]').innerText(), 'Music')
          assert.equal(await device.locator('#cast-label').innerText(), 'Guitarist')
          if (phone) {
            await device.locator('#modes').getByText('Solo', { exact: true }).click()
            await device.setViewportSize({ width: 844, height: 390 })
            assert.deepEqual(await modes.allTextContents(), ['Music', 'Solo'])
            assert.equal(await device.locator('#modes button[aria-pressed="true"]').innerText(), 'Solo')
          }
          assert.ok(await device.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        } finally {
          await device.close()
        }
      }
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

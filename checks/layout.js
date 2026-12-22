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
    await $('#rotation').click()
    await inspect('landing-light')
    await $('#theme').click()
    await inspect('landing-dark')
    await p.getByLabel('Next character').click()
    await p.getByText('Kathputli', { exact: true }).waitFor()
    await p.getByLabel('Previous character').click()
    await p.setViewportSize({ width: 390, height: 844 })
    await inspect('landing-mobile', false)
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
    await inspect('studio-mobile')
    await p.setViewportSize({ width: 844, height: 390 })
    await inspect('landscape', false)
    await p.setViewportSize({ width: 1366, height: 768 })
    await inspect('solo-dark')
    await $('#theme').click()
    await inspect('solo-light')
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
    for (const name of ['Duo', 'Theatre', 'Music']) {
      if (name === 'Theatre') await $('#theme').click()
      await $('#modes').getByText(name, { exact: true }).click()
      assert.equal(await $('#character').isDisabled(), name === 'Music')
      assert.equal(await $('#theatre').isVisible(), name === 'Theatre')
      await inspect(name.toLowerCase())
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

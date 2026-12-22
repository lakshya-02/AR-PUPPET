import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const url = new URL(process.argv[2])
assert.equal(url.protocol, 'https:')
const browser = await chromium.launch({
  channel: process.env.PUPPET_BROWSER || 'chrome',
  args: ['--use-fake-device-for-media-stream'],
})
try {
  const page = await browser.newPage({ permissions: ['camera'] })
  const responses = []
  page.on('response', (r) => responses.push(r))
  const entry = await page.goto(url.origin)
  assert.equal(entry.status(), 200)
  assert.equal(new URL(entry.url()).origin, url.origin)
  assert.ok(entry.headers()['strict-transport-security'])
  assert.match(entry.headers()['permissions-policy'], /microphone=\(\)/)
  await page.locator('#launch').click()
  await page.locator('#camera').click()
  await page.waitForFunction(
    () => /Show an open hand|Tracking hand/.test(document.querySelector('#status').textContent),
    null,
    { timeout: 45000 },
  )
  await page.locator('#camera').click()
  for (const [pattern, type] of [
    [/\.task$/, 'application/octet-stream'],
    [/\.wasm$/, 'application/wasm'],
    [/\/landmarks-.*\.js$/, 'javascript'],
  ]) {
    const asset = responses.find((r) => pattern.test(r.url()))
    assert.ok(asset?.ok(), String(pattern))
    assert.ok(asset.headers()['content-type'].includes(type), type)
    assert.match(asset.headers()['content-security-policy'], /frame-ancestors 'none'/)
  }
  assert.ok(responses.every((r) => new URL(r.url()).origin === url.origin))
  console.log('HTTPS and local tracking smoke test passed', url.origin)
} finally {
  await browser.close()
}

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Quality } from '../src/quality.js'
test('Auto reduces slow rendering, skips idle gaps, recovers and respects overrides', () => {
  const q = new Quality()
  let t = 0
  for (let i = 0; i < 60; i++) q.performance((t += 30), 'Auto')
  assert.equal(q.low, true)
  for (let i = 0; i < 320; i++) q.performance((t += 16), 'Auto')
  assert.equal(q.low, false)
  assert.equal(q.performance((t += 4000), 'Auto'), false)
  assert.equal(q.performance((t += 10), 'Performance'), true)
  assert.equal(q.performance(t + 20, 'High Quality'), false)
})

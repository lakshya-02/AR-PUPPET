import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Springs, presets, settings } from '../src/physics.js'

const frame = { x: 0, y: 0, scale: 60, angle: 0, side: 1 }
function run(config, rapid = false) {
  const sim = new Springs(),
    trace = []
  for (let i = 0; i < 600; i++) {
    const x = rapid && i < 120 ? (i % 2 ? 8 : -8) : 0.55
    const result = sim.advance(
      Array(5).fill({ x, y: 0 }),
      { ...frame, x: x * 200 },
      (i * 1000) / 60 + (i > 110 ? 300 : 0),
      config,
    )
    for (const p of sim.points)
      assert.ok(Math.abs(p.vx) <= 10 && Math.abs(p.vy) <= 10 && Math.abs(p.x) <= 1.5)
    trace.push(result[0].x)
  }
  return trace
}
test('springs respond immediately, overshoot, damp and settle', () => {
  const soft = run(settings('Soft and Bouncy'))
  assert.ok(soft[0] > 0 && soft[0] < 0.55)
  assert.ok(Math.max(...soft) > 0.6)
  assert.ok(Math.max(...run({ ...settings('Soft and Bouncy'), damping: 110 })) < Math.max(...soft))
  assert.ok(Math.abs(soft.at(-1) - 0.55) < 0.001)
  assert.equal(run({ ...settings(), intensity: 0 })[0], 0.55)
})
test('every preset withstands rapid gestures and dropped frames', () => {
  for (const name in presets) assert.ok(Math.abs(run(settings(name), true).at(-1) - 0.55) < 0.001)
})

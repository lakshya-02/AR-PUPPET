import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  AutoMotionStyle,
  Springs,
  motionSettings,
  characterMotionSettings,
  orientationAmount,
  presets,
  settings,
} from '../src/physics.js'
import { characters } from '../src/performance.js'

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
test('gravity makes the puppet hang below steady fingertip controls', () => {
  const sim = new Springs()
  const target = Array.from({ length: 5 }, () => ({ x: 0, y: 0 }))
  const config = settings()
  const stationary = { ...frame, x: 0 }
  for (let i = 0; i < 600; i++) sim.advance(target, stationary, (i * 1000) / 60, config)
  assert.ok(sim.bob < -0.06, `expected visible gravity sag, got ${sim.bob}`)
})

test('hand travel makes the suspended puppet sway and then settle', () => {
  const sim = new Springs()
  const target = Array.from({ length: 5 }, () => ({ x: 0, y: 0 }))
  const config = settings()
  for (let i = 0; i < 600; i++) sim.advance(target, { ...frame, x: 0 }, (i * 1000) / 60, config)
  let peakSway = 0
  for (let i = 600; i < 660; i++) {
    const x = i < 615 ? (i - 600) * 8 : 120
    sim.advance(target, { ...frame, x }, (i * 1000) / 60, config)
    peakSway = Math.max(peakSway, Math.abs(sim.sway))
  }
  assert.ok(peakSway > 0.08, `expected visible suspension sway, got ${peakSway}`)
  for (let i = 660; i < 1020; i++) sim.advance(target, { ...frame, x: 120 }, (i * 1000) / 60, config)
  assert.ok(Math.abs(sim.sway) < 0.02, `expected damped settling, got ${sim.sway}`)
})
test('default fingertip control follows a target promptly without losing its hanging feel', () => {
  const sim = new Springs()
  const target = Array.from({ length: 5 }, () => ({ x: 0, y: 0 }))
  const config = settings()
  for (let i = 0; i < 240; i++) sim.advance(target, frame, (i * 1000) / 60, config)
  target[0].x = 0.5
  for (let i = 240; i < 243; i++) sim.advance(target, frame, (i * 1000) / 60, config)
  assert.ok(sim.motion[0].x > 0.34, `expected prompt control response, got ${sim.motion[0].x}`)
  assert.ok(sim.bob < -0.06, `expected the puppet to remain suspended, got ${sim.bob}`)
})
test('ordinary doll profiles respond faster without changing sag or other acts', () => {
  function response(speed) {
    const sim = new Springs()
    const target = Array.from({ length: 5 }, () => ({ x: 0, y: 0 }))
    const config = settings()
    for (let i = 0; i < 240; i++) sim.advance(target, frame, (i * 1000) / 60, config, speed)
    target[4].x = 0.5
    for (let i = 240; i < 243; i++) sim.advance(target, frame, (i * 1000) / 60, config, speed)
    const immediate = sim.motion[4].x
    for (let i = 243; i < 420; i++) sim.advance(target, frame, (i * 1000) / 60, config, speed)
    return { immediate, settled: sim.motion[4].x, sag: sim.bob }
  }
  for (const [name, before] of [
    ['Street Star', 1],
    ['Kathputli', 0.84],
    ['Folk Dancer', 1.18],
  ]) {
    const old = response(before)
    const tuned = response(characters[name].speed)
    assert.ok(tuned.immediate > old.immediate + 0.02)
    assert.ok(Math.abs(tuned.settled - 0.5) < 0.001)
    assert.ok(Math.abs(tuned.sag - old.sag) < 0.001 && tuned.sag < -0.06)
    assert.equal(characters[name].loose, true)
  }
  for (const [name, speed] of [
    ['Guitarist', 0.93],
    ['Jester', 1.3],
    ['Robot', 1.5],
  ]) {
    assert.equal(characters[name].speed, speed)
    assert.equal(characters[name].loose, undefined)
  }
})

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

test('the same suspension gesture produces similar sway across render rates', () => {
  const peaks = [30, 60, 120, 144].map((rate) => {
    const sim = new Springs()
    const target = Array.from({ length: 5 }, () => ({ x: 0, y: 0 }))
    let peak = 0
    for (let i = 0; i <= rate * 5; i++) {
      const t = i / rate
      const x = t > 1 && t < 3 ? 60 * Math.sin((t - 1) * Math.PI) : 0
      sim.advance(target, { ...frame, x }, t * 1000, settings())
      peak = Math.max(peak, Math.abs(sim.sway))
    }
    assert.ok(Math.abs(sim.sway) < 0.001)
    return peak
  })
  assert.ok(Math.min(...peaks) > 0.04)
  assert.ok(Math.max(...peaks) - Math.min(...peaks) < 0.003, peaks.join(', '))
})

test('reacquiring a reflected or rescaled palm does not throw the puppet', () => {
  const sim = new Springs()
  const target = Array.from({ length: 5 }, () => ({ x: 0, y: 0 }))
  const config = settings()
  for (let i = 0; i < 120; i++) sim.advance(target, frame, (i * 1000) / 60, config)
  sim.advance(target, { ...frame, x: 1000, scale: 120, side: -1 }, 2000, config)
  sim.advance(target, { ...frame, x: -1000, scale: 120, side: -1 }, 3200, config)
  assert.ok(Math.abs(sim.sway) < 0.001)
  assert.ok(sim.points.every((p) => [p.x, p.y, p.vx, p.vy].every(Number.isFinite)))
})

test('suspended torso has a bounded pendulum follow-through across render rates', () => {
  const peaks = [30, 60, 120, 144].map((rate) => {
    const sim = new Springs()
    const target = Array.from({ length: 5 }, () => ({ x: 0, y: 0 }))
    const config = settings()
    let peak = 0,
      negative = 0,
      positive = 0
    for (let i = 0; i <= rate * 6; i++) {
      const t = i / rate
      const x = t < 1 ? 0 : t < 1.25 ? (t - 1) * 480 : 120
      const angle = t > 2 && t < 2.5 ? Math.sin((t - 2) * 2 * Math.PI) * 0.3 : 0
      sim.advance(target, { ...frame, x, angle }, t * 1000, config)
      assert.ok(Number.isFinite(sim.suspensionAngle) && Math.abs(sim.suspensionAngle) <= 0.32)
      peak = Math.max(peak, Math.abs(sim.suspensionAngle))
      negative = Math.min(negative, sim.suspensionAngle)
      positive = Math.max(positive, sim.suspensionAngle)
    }
    assert.ok(
      negative < -0.05 && positive > 0.01,
      'pendulum trails, overshoots and responds to wrist motion',
    )
    assert.ok(Math.abs(sim.suspensionAngle) < 0.002)
    return peak
  })
  assert.ok(Math.max(...peaks) - Math.min(...peaks) < 0.025, peaks.join(', '))
})

test('wrist rotation takes the shortest angular path and discontinuities clear pending swing', () => {
  const target = Array.from({ length: 5 }, () => ({ x: 0, y: 0 }))
  const config = settings()
  const sim = new Springs()
  sim.advance(target, { ...frame, angle: Math.PI - 0.01 }, 0, config)
  sim.advance(target, { ...frame, angle: -Math.PI + 0.01 }, 16.67, config)
  assert.ok(Math.abs(sim.suspensionAngle) < 0.02)
  for (let i = 2; i < 15; i++) sim.advance(target, { ...frame, x: i * 8, angle: 0.3 }, i * 16.67, config)
  assert.ok(Math.abs(sim.suspensionAngle) > 0.01)
  // The live pipeline calls this on partial loss/reacquisition, before any new anchor.
  sim.resetSuspension()
  sim.advance(target, { ...frame, x: 700, angle: -0.2 }, 245, config)
  assert.equal(sim.suspensionAngle, 0)
  assert.equal(sim.suspensionVelocity, 0)
  sim.advance(target, { ...frame, side: -1, scale: 110, angle: -0.15, x: 1000 }, 250, config)
  assert.equal(sim.suspensionAngle, 0)
  assert.equal(sim.suspensionVelocity, 0)
  sim.advance(target, { ...frame, side: -1, scale: 110, angle: 0.5, x: -600 }, 1000, config)
  assert.equal(sim.suspensionAngle, 0)
  assert.equal(sim.suspensionVelocity, 0)
})

test('hanging depth falls and settles independently at fixed simulation rates', () => {
  const traces = [30, 60, 120, 144].map((rate) => {
    const sim = new Springs()
    const other = new Springs()
    const samples = []
    for (let i = 0; i <= rate * 4; i++) {
      const t = i / rate
      const angle = t < 1 || t >= 2.5 ? 0 : Math.PI / 2
      const depth = sim.hangDepth(angle, t * 1000, true)
      assert.ok(depth >= 0 && depth <= 1)
      assert.equal(other.hangDepth(0, t * 1000, true), 0)
      if (i === rate) assert.ok(depth < 0.2, 'tilt starts a drop instead of snapping')
      if (i === rate * 2) assert.ok(depth > 0.95, 'tilted pose reaches full suspension')
      if (i === rate * 3) samples.push(depth)
    }
    assert.ok(sim.hangingDepth < 0.01, 'upright pose returns and settles')
    return samples[0]
  })
  assert.ok(Math.max(...traces) - Math.min(...traces) < 0.025, traces.join(', '))
})

test('tracking interruption stops depth velocity without snapping on recovery', () => {
  const sim = new Springs()
  sim.hangDepth(0, 0, true)
  sim.hangDepth(Math.PI / 2, 33, true)
  const during = sim.hangDepth(Math.PI / 2, 66, true)
  assert.ok(during > 0 && during < 1)
  assert.equal(sim.hangDepth(0, 70, false), during)
  assert.equal(sim.hangDepth(Math.PI, 500, true), during)
  assert.ok(sim.hangDepth(Math.PI, 516, true) > during)
})

test('auto motion styles blend continuously across calibrated roll and pitch with stable labels', () => {
  const neutral = { angle: 0, pitch: 0 }
  const deg = (n) => (n * Math.PI) / 180
  assert.equal(orientationAmount({ angle: deg(7), pitch: deg(-5) }, neutral), 0)
  assert.ok(orientationAmount({ angle: deg(52.5), pitch: 0 }, neutral) > 0.49)
  assert.equal(orientationAmount({ angle: deg(90), pitch: 0 }, neutral), 1)
  assert.equal(orientationAmount({ angle: 0, pitch: deg(55) }, neutral), 1)
  assert.equal(orientationAmount({ angle: 0, pitch: deg(-55) }, neutral), 1)
  assert.equal(orientationAmount({ angle: 0, pitch: deg(-20) }, { angle: 0, pitch: deg(20) }), 0)
  assert.equal(orientationAmount({ angle: 0, pitch: null }, neutral), 0)
  assert.deepEqual(motionSettings(0), settings('Classic Wooden Marionette'))
  assert.deepEqual(motionSettings(0.5), settings('Natural Swing'))
  assert.deepEqual(motionSettings(1), settings('Loose Ragdoll'))
  assert.equal(Object.keys(presets).length, 3)
  assert.deepEqual(settings('Ragdoll'), settings('Loose Ragdoll'))
  const style = new AutoMotionStyle()
  const stepTo = (pose, start, duration, tracked = true) => {
    let prev = style.amount
    for (let t = start; t <= start + duration; t += 16) {
      style.update(pose, neutral, t, tracked)
      assert.ok(Math.abs(style.amount - prev) < 0.09, 'no discrete style jump')
      prev = style.amount
    }
  }
  stepTo({ angle: 0, pitch: 0 }, 0, 160)
  assert.equal(style.label, 'Classic Wooden Marionette')
  stepTo({ angle: deg(52.5), pitch: 0 }, 176, 800)
  assert.equal(style.label, 'Natural Swing')
  stepTo({ angle: deg(90), pitch: 0 }, 992, 800)
  assert.equal(style.label, 'Loose Ragdoll')
  assert.ok(style.amount > 0.98)
  const held = style.amount
  stepTo({ angle: 0, pitch: 0 }, 1808, 320, false)
  assert.equal(style.amount, held, 'faded tracking does not switch style')
  stepTo({ angle: 0, pitch: 0 }, 2144, 1100)
  assert.equal(style.label, 'Classic Wooden Marionette')
  assert.ok(style.amount < 0.01)
})

test('automatic style trajectory remains bounded across frame rates and preserves suspension', () => {
  const neutral = { angle: 0, pitch: 0 }
  for (const rate of [30, 60, 120, 144]) {
    const sim = new Springs(),
      target = Array.from({ length: 5 }, () => ({ x: 0.3, y: 0 }))
    for (let i = 0; i <= rate * 4; i++) {
      const now = (i * 1000) / rate
      const angle = now < 1000 ? 0 : now < 2000 ? Math.PI / 2 : 0
      const cfg = sim.autoMotion.update({ angle, pitch: 0 }, neutral, now, true)
      sim.advance(target, frame, now, cfg)
      assert.ok(sim.motion.every((v) => Number.isFinite(v.x) && Math.abs(v.x) <= 1.3))
      assert.ok(Math.abs(sim.sway) <= 0.38 && Math.abs(sim.bob) <= 0.25)
    }
    assert.equal(sim.autoMotion.label, 'Classic Wooden Marionette')
    assert.ok(sim.bob < -0.06)
  }
})

test('each character has its own automatic default, while specialty control is invariant across palm styles', () => {
  const configs = Object.keys(characters).map((name) => JSON.stringify(characterMotionSettings(name)))
  assert.equal(new Set(configs).size, configs.length)
  for (const name of ['Street Star', 'Kathputli', 'Folk Dancer']) {
    assert.notDeepEqual(characterMotionSettings(name, 0), characterMotionSettings(name, 1))
    assert.ok(characterMotionSettings(name, 1).elasticity > characterMotionSettings(name, 0).elasticity)
  }
  for (const name of ['Guitarist', 'Jester', 'Robot'])
    assert.deepEqual(characterMotionSettings(name, 0), characterMotionSettings(name, 1))
})

test('forward pitch may loosen Auto motion but upright screen roll stays in compact placement', () => {
  const sim = new Springs()
  const neutral = { angle: 0, pitch: 0 }
  for (let i = 0; i < 120; i++) {
    const t = (i * 1000) / 60
    sim.autoMotion.update({ angle: 0, pitch: Math.PI / 3 }, neutral, t, true)
    assert.equal(sim.hangDepth(0, t, true), 0)
  }
  assert.equal(sim.autoMotion.label, 'Loose Ragdoll')
  for (let i = 120; i < 180; i++) sim.hangDepth(Math.PI / 2, (i * 1000) / 60, true)
  assert.ok(sim.hangingDepth > 0.95)
})

test('taut string control tracks rapid finger pulls while torso gravity remains independent', () => {
  const limits = [
    ['Classic Wooden Marionette', 0.31, 0.15],
    ['Natural Swing', 0.25, 0.22],
    ['Loose Ragdoll', 0.2, 0.42],
  ]
  for (const [name, first, errLimit] of limits) {
    const sim = new Springs(),
      config = settings(name)
    const targets = Array.from({ length: 5 }, () => ({ x: 0, y: 0 }))
    const speed = characters['Street Star'].speed
    for (let i = 0; i < 120; i++) sim.advance(targets, frame, (i * 1000) / 60, config, speed)
    const sag = sim.bob
    targets[0].x = 0.5
    let peak = 0
    for (let i = 120; i < 180; i++) {
      const x = sim.advance(targets, frame, (i * 1000) / 60, config, speed)[0].x
      if (i === 120) assert.ok(x > first, name + ' first frame ' + x)
      peak = Math.max(peak, x)
    }
    assert.ok(peak < 0.68)
    let error = 0
    for (let i = 180; i < 360; i++) {
      targets[0].x = 0.65 * Math.sin(((i - 180) * 2 * Math.PI * 3) / 60)
      const motion = sim.advance(targets, frame, (i * 1000) / 60, config, speed)
      error += (motion[0].x - targets[0].x) ** 2
      assert.ok(Math.abs(motion[0].x) <= 1.3)
    }
    assert.ok(
      Math.sqrt(error / 180) < errLimit,
      name + ' rapid tracking error ' + Math.sqrt(error / 180),
    )
    for (let i = 360; i < 720; i++) {
      targets[0].x = 0
      sim.advance(targets, frame, (i * 1000) / 60, config, speed)
    }
    assert.ok(Math.abs(sim.motion[0].x) < 0.001)
    assert.ok(Math.abs(sim.bob - sag) < 0.001, 'torso gravity still settles independently')
  }
})

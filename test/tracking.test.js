import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { controls, measure, project, remap, Tracker } from '../src/tracking.js'
import { poseRig, solve } from '../src/rig.js'
import { Hand, assign, observations } from '../src/hands.js'

const mapping = [0, 1, 2, 3, 4]
function hand(dx = 0, angle = 0, zoom = 1, flip = 1) {
  const points = Array.from({ length: 21 }, () => [0, 0])
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 31
    points[5 + i * 4] = [x, 92]
    points[6 + i * 4] = [x, 126]
    points[8 + i * 4] = [x * 1.45, 185 - Math.abs(x) * 0.38]
  }
  points[4] = [-103, 73]
  return points.map(([x, y]) => ({
    x: (320 + dx + zoom * (flip * x * Math.cos(angle) - y * Math.sin(angle))) / 640,
    y: 1 - (140 + zoom * (flip * x * Math.sin(angle) + y * Math.cos(angle))) / 480,
  }))
}
const read = (p) => measure(p, 640, 480)
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' != ' + b)

test('calibration cancels translation, scale, roll and hand reflection', () => {
  const tracker = new Tracker()
  for (let i = 0; i < 5; i++) tracker.update(read(hand()), 33 * i, 0.35)
  assert.ok(tracker.neutral)
  const other = read(hand(55, 0.6, 1.3, -1))
  near(other.angle, 0.6)
  near(other.scale / tracker.pose.scale, 1.3)
  other.local.forEach((p, i) => {
    near(p.x, tracker.neutral[i].x)
    near(p.y, tracker.neutral[i].y)
  })
  const bent = hand()
  bent[8].y += 0.04
  tracker.update(read(bent), 166, 0.35)
  assert.notDeepEqual(tracker.neutral, tracker.pose.local)
  assert.ok(tracker.calibrate())
  assert.deepEqual(tracker.neutral, tracker.pose.local)
})
test('each finger moves only its assigned part, swapping preserves one-to-one mapping', () => {
  const swapped = remap(mapping, 1, 2)
  assert.deepEqual(swapped, [0, 2, 1, 3, 4])
  const neutral = read(hand()).local
  for (const i of mapping) {
    const changed = hand()
    changed[4 + i * 4].x += 0.06
    controls(read(changed).local, neutral, swapped, 1.2).forEach(({ x, y }, j) => {
      assert.equal(x > 0, j === swapped[i])
      near(y, 0)
    })
  }
  const jitter = hand()
  jitter[4].x += 0.002
  near(controls(read(jitter).local, neutral, mapping, 2)[0].x, 0)
})
test('cover crop aligns all markers for both mirror settings and aspect ratios', () => {
  for (const [w, h] of [
    [360, 700],
    [960, 450],
  ])
    for (const mirror of [true, false]) {
      const source = hand(40, 0.5)
      const pose = project(read(source), 640, 480, w, h, mirror)
      const factor = Math.max(w / 640, h / 480)
      pose.markers.forEach(({ x, y }, i) => {
        const tip = source[4 + i * 4]
        near(x, w / 2 + (mirror ? -1 : 1) * (tip.x - 0.5) * 640 * factor)
        near(y, h / 2 + (0.5 - tip.y) * 480 * factor)
      })
    }
})
test('loss holds, fades, and blends a short reacquisition even with smoothing off', () => {
  const t = new Tracker()
  t.update(read(hand()), 0, 0)
  t.update(null, 60, 0)
  assert.equal(t.calibrate(), false)
  assert.equal(t.opacity(130), 1)
  assert.ok(t.opacity(300) > 0 && t.opacity(300) < 1)
  assert.equal(t.opacity(500), 0)
  near(t.pose.x, 320)
  t.update(read(hand(100)), 120, 0)
  assert.ok(t.pose.x > 320 && t.pose.x < 370)
  t.update(read(hand(-90)), 800, 0.5)
  near(t.pose.x, 230)
})
test('invalid or closed hands cannot initialize neutral', () => {
  assert.equal(read([]), null)
  const p = hand()
  p[8] = p[5]
  const t = new Tracker()
  for (let i = 0; i < 10; i++) t.update(read(p), i * 30, 0.2)
  assert.equal(t.neutral, null)
  assert.equal(t.calibrate(), false)
})
test('IK maintains both bone lengths at zero and excessive reach', () => {
  for (const x of [0, 0.7, 100]) {
    const { start, joint, end } = solve(new Vector3(), new Vector3(x, 0, 0), 1, new Vector3(0, 0, 1))
    near(start.distanceTo(joint), 1)
    near(joint.distanceTo(end), 1)
    assert.ok(start.distanceTo(end) <= 2)
  }
})
test('finger displacement reaches its own joint in the live rig', () => {
  const neutral = read(hand()).local
  const rig = (p) => poseRig(controls(read(p).local, neutral, mapping, 1.2), false)
  const rest = rig(hand())
  for (const finger of mapping) {
    const moved = hand()
    moved[4 + finger * 4].x += finger < 2 ? 0.04 : -0.04
    const pose = rig(moved)
    const tip = (model, i) => (i === 2 ? model.face : model.limbs[i].end)
    assert.ok(tip(rest, finger).distanceTo(tip(pose, finger)) > 0.04)
    if (finger !== 2) {
      for (const other of mapping.filter((i) => i !== finger)) {
        near(tip(rest, other).distanceTo(tip(pose, other)), 0)
      }
    }
  }
})

test('roll wraps smoothly and a hand change waits for fade before recalibration', () => {
  const tracker = new Tracker()
  for (let i = 0; i < 5; i++) tracker.update(read(hand(0, Math.PI - 0.01)), i * 33, 0.35)
  tracker.update(read(hand(0, -Math.PI + 0.01)), 165, 0.35)
  assert.ok(Math.abs(tracker.pose.angle) > 3.1)
  const opposite = read(hand(0, 0, 1, -1))
  tracker.update(opposite, 200, 0.35)
  assert.equal(tracker.tracking, false)
  assert.ok(tracker.neutral)
  tracker.update(opposite, 700, 0.35)
  assert.equal(tracker.neutral, null)
  assert.equal(tracker.pose.side, -1)
})
test('two hands cross, reorder, overlap, lose one stream and recover independently', () => {
  const hands = [new Hand(), new Hand()]
  const sample = (x, index) => ({
    landmarks: hand(x, 0, 1, index ? 1 : -1),
    label: index ? 'Right' : 'Left',
    score: 0.96,
  })
  for (let i = 0; i < 16; i++) {
    const x = (i - 8) * 16,
      time = i * 33
    const input = [sample(x, 0), sample(-x, 1)]
    if (i === 8) {
      input[1].label = 'Left'
      input[1].score = 0.59
    }
    if (i >= 10 && i < 14) input.shift()
    if (i % 2) input.reverse()
    const assigned = assign(hands, observations(input, 640, 480), time, true)
    hands.forEach((h, j) => h.accept(assigned[j], time, 0.2))
    assert.equal(hands[1].tracking, true)
    near(hands[1].sample.x, 320 - x)
    assert.equal(hands[0].tracking, input.length === 2)
    if (i === 6) {
      const b = hands[1].neutral
      assert.ok(hands[0].calibrate())
      assert.equal(hands[1].neutral, b)
      assert.notEqual(hands[0].neutral, b)
    }
  }
  assert.ok(hands[0].tracking)
  near(hands[0].sample.x, 432)
})

test('outward arm controls retain travel near extension without stretching bones', () => {
  const pose = (x) => {
    const motion = Array.from({ length: 5 }, () => ({ x: 0, y: 0 }))
    motion[4].x = x
    return poseRig(motion, false).limbs[4]
  }
  const middle = pose(0.2)
  const outer = pose(1.15)
  assert.ok(outer.start.distanceTo(outer.end) - middle.start.distanceTo(middle.end) > 0.08)
  for (const limb of [middle, outer]) {
    near(limb.start.distanceTo(limb.joint), 0.94)
    near(limb.joint.distanceTo(limb.end), 0.94)
  }
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { controls, hangAmount, hangFrame, measure, project, remap, Tracker } from '../src/tracking.js'
import { poseRig, solve } from '../src/rig.js'
import { Hand, assign, observations } from '../src/hands.js'
import { orientationAmount } from '../src/physics.js'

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
test('large finger steps and palm motion respond promptly without accelerating unrelated jitter', () => {
  for (const interval of [16, 33, 66]) {
    const tracker = new Tracker()
    const neutral = read(hand())
    tracker.update(neutral, 0, 0.35)
    const step = {
      ...neutral,
      x: neutral.x + neutral.scale * 0.4,
      local: neutral.local.map((p, i) => ({
        ...p,
        x: p.x + (i === 2 ? 0.42 : 0.013),
      })),
    }
    tracker.update(step, interval, 0.35)
    const originalAlpha = 1 - Math.exp(-interval / (6 + 0.35 * 85))
    const fast = (tracker.pose.local[2].x - neutral.local[2].x) / 0.42
    assert.ok(fast > originalAlpha, 'adaptive finger follows first observation faster')
    assert.ok(fast >= 1 - Math.exp(-interval / 18), 'sub-18ms effective time constant')
    near((tracker.pose.x - neutral.x) / (neutral.scale * 0.4), fast)
    near((tracker.pose.local[1].x - neutral.local[1].x) / 0.013, originalAlpha)
    tracker.update(neutral, interval * 2, 0.35)
    assert.ok(tracker.pose.local[2].x >= neutral.local[2].x)
    assert.ok(tracker.pose.local[2].x < neutral.local[2].x + 0.42)
    for (let i = 3; i <= 14; i++) tracker.update(neutral, i * interval, 0.35)
    assert.ok(Math.abs(tracker.pose.local[2].x - neutral.local[2].x) < 0.005)
  }
})

test('regular acquired frames smooth identically despite variable worker delivery intervals', () => {
  const a = new Tracker(),
    b = new Tracker()
  const pose = read(hand())
  a.update(pose, 20, 0.35, 0)
  b.update(pose, 80, 0.35, 0)
  for (let i = 1; i <= 5; i++) {
    const next = read(hand(i * 14))
    a.update(next, i * 33 + 20, 0.35, i * 33)
    b.update(next, i * 33 + 80 + (i % 2 ? 20 : 0), 0.35, i * 33)
    near(a.pose.x, b.pose.x)
    assert.equal(b.opacity(b.lastSeen), 1)
  }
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

test('looser ordinary doll rig responds to small X/Y moves and keeps fixed bone lengths', () => {
  const pose = (index, x, y, loose, preview = false) => {
    const motion = Array.from({ length: 5 }, () => ({ x: 0, y: 0 }))
    motion[index] = { x, y }
    return poseRig(motion, preview, {}, loose).limbs[index]
  }
  for (const preview of [false, true]) {
    for (const [index, sign] of [
      [0, -1],
      [4, 1],
    ]) {
      const baseline = pose(index, 0, 0, false, preview)
      const rest = pose(index, 0, 0, true, preview)
      const formerX = pose(index, sign * 0.2, 0, false, preview)
      const movedX = pose(index, sign * 0.2, 0, true, preview)
      const formerY = pose(index, 0, 0.2, false, preview)
      const movedY = pose(index, 0, 0.2, true, preview)
      assert.ok(sign * (movedX.end.x - rest.end.x) > sign * (formerX.end.x - baseline.end.x) + 0.1)
      assert.ok(movedY.end.y - rest.end.y > formerY.end.y - baseline.end.y)
      for (const v of [-1.3, 0, 1.3]) {
        const limb = pose(index, v, v, true, preview)
        near(limb.start.distanceTo(limb.joint), 0.94)
        near(limb.joint.distanceTo(limb.end), 0.94)
      }
    }
    for (const index of [1, 3]) {
      const rest = pose(index, 0, 0, true, preview)
      const raised = pose(index, 0, 0.3, true, preview)
      assert.ok(raised.end.y > rest.end.y + 0.3)
      near(raised.start.distanceTo(raised.joint), 0.97)
      near(raised.joint.distanceTo(raised.end), 0.97)
    }
  }
})

test('live marionette hangs below both hands while projected fingertips remain exact', () => {
  for (const [w, h] of [
    [360, 700],
    [960, 450],
  ])
    for (const mirror of [false, true])
      for (const flip of [-1, 1])
        for (const angle of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
          const projected = project(read(hand(35, angle, 1, flip)), 640, 480, w, h, mirror)
          const frame = hangFrame(projected, w, h)
          assert.deepEqual(frame.markers, projected.markers)
          assert.equal(frame.side, projected.side)
          assert.ok(Math.abs(frame.angle) <= 0.35)
          const lowest = Math.min(...projected.markers.map((p) => p.y))
          const margin = Math.max(8, Math.min(16, h * 0.025))
          // Below all fingertips whenever enough stage room exists; near an edge
          // the whole doll stays in frame rather than disappearing underneath it.
          if (lowest > margin + 7.5 * frame.scale + 16) assert.ok(frame.y + 3.5 * frame.scale < lowest)
          assert.ok(frame.y - 3.6 * frame.scale >= margin - 1e-6)
          assert.ok(frame.y + 3.9 * frame.scale <= h - margin + 1e-6)
          assert.ok(frame.scale > 0 && frame.scale <= projected.scale / 4.25)
        }
})

test('hanging root follows hand travel continuously and stays in the viewport at the edges', () => {
  const center = {
    x: 400,
    y: 330,
    scale: 130,
    angle: 0.2,
    side: 1,
    markers: mapping.map((i) => ({ x: 350 + i * 25, y: 340 + i * 2 })),
  }
  const shift = (dx, dy) => ({
    ...center,
    x: center.x + dx,
    y: center.y + dy,
    markers: center.markers.map((p) => ({ x: p.x + dx, y: p.y + dy })),
  })
  const rest = hangFrame(center, 800, 600)
  const moved = hangFrame(shift(45, 25), 800, 600)
  near(moved.x - rest.x, 45)
  assert.ok(moved.y > rest.y && moved.y - rest.y <= 25)
  assert.ok(rest.y - 3.3 * rest.scale >= 0)
  let previous
  for (let y = 330; y >= -10; y--) {
    const source = shift(-355, y - center.y)
    const frame = hangFrame(source, 800, 600)
    assert.deepEqual(frame.markers, source.markers)
    assert.ok(Number.isFinite(frame.x) && Number.isFinite(frame.y) && frame.scale > 0)
    assert.ok(frame.y - 3.6 * frame.scale >= 15 - 1e-6)
    assert.ok(frame.y + 3.9 * frame.scale <= 585 + 1e-6)
    if (previous)
      assert.ok(Math.abs(previous.y - frame.y) < 2 && Math.abs(previous.scale - frame.scale) < 1)
    previous = frame
  }
  assert.ok(previous.scale < rest.scale)
})

test('curling a fingertip inside the palm envelope does not move the suspended body', () => {
  const hand = {
    x: 400,
    y: 400,
    scale: 100,
    angle: Math.PI,
    side: 1,
    palm: [{ x: 400, y: 280 }],
    markers: mapping.map((i) => ({ x: 340 + i * 30, y: 285 + i * 3 })),
  }
  const before = hangFrame(hand, 800, 600)
  const curled = { ...hand, markers: hand.markers.map((p, i) => (i === 0 ? { ...p, y: p.y + 36 } : p)) }
  const after = hangFrame(curled, 800, 600)
  near(before.y, after.y)
  near(before.scale, after.scale)
  assert.notDeepEqual(before.markers, after.markers)
})

test('upright and sideways hands support a closer character without shortening the exact pointers', () => {
  const source = {
    x: 400,
    y: 350,
    scale: 180,
    angle: 0,
    side: 1,
    markers: mapping.map((i) => ({ x: 340 + i * 30, y: 370 + i * 3 })),
  }
  const normal = hangFrame(source, 800, 600)
  const sideways = hangFrame({ ...source, angle: Math.PI / 2 }, 800, 600)
  assert.ok(normal.y + 3.9 * normal.scale > source.y - 45, 'head stays near lower palm while upright')
  assert.ok(normal.y + 3.9 * normal.scale < Math.min(...source.markers.map((p) => p.y)))
  assert.ok(sideways.y + 3.9 * sideways.scale < source.y - 20, 'sideways palm uses freefall clearance')
  assert.ok(normal.y + 3.9 * normal.scale > sideways.y + 3.9 * sideways.scale + 20)
  assert.deepEqual(normal.markers, source.markers)
  let previous = normal
  for (let n = 1; n <= 180; n++) {
    const frame = hangFrame({ ...source, angle: (n * Math.PI) / 180 }, 800, 600)
    assert.ok(Math.abs(frame.y - previous.y) < 4 && Math.abs(frame.scale - previous.scale) < 1)
    assert.ok(frame.y + 3.5 * frame.scale < Math.min(...source.markers.map((p) => p.y)))
    previous = frame
  }
  const low = hangFrame({ ...source, y: 100 }, 800, 600)
  assert.ok(
    low.scale < normal.scale && low.fit === 1,
    'upright control keeps a usable minimum even near the lower edge',
  )
  assert.ok(low.scale * 7.5 >= 600 * 0.22 - 1e-6)
  assert.ok(low.y - 3.6 * low.scale >= 15 - 1e-6, 'low hand fits the whole doll')
})

test('large upright hand places the doll near its palm regardless of a distant low thumb', () => {
  const close = {
    x: 836,
    y: 339,
    scale: 230,
    angle: 0.05,
    side: 1,
    markers: [
      { x: 617, y: 338 },
      { x: 720, y: 552 },
      { x: 796, y: 590 },
      { x: 839, y: 568 },
      { x: 930, y: 510 },
    ],
  }
  const frame = hangFrame(close, 1105, 616)
  assert.deepEqual(frame.markers, close.markers)
  const top = frame.y + 3.9 * frame.scale
  const wrist = close.y - close.scale * 0.58 * Math.cos(close.angle)
  assert.ok(top > wrist + 40, `head should be close to the palm, got ${top}`)
  assert.ok(top < Math.min(...close.markers.slice(1).map((p) => p.y)) - 6)
  const shiftedThumb = {
    ...close,
    markers: close.markers.map((p, i) => (i === 0 ? { ...p, y: 100 } : p)),
  }
  const shifted = hangFrame(shiftedThumb, 1105, 616)
  near(shifted.y, frame.y)
  near(shifted.scale, frame.scale)
  assert.deepEqual(shifted.markers, shiftedThumb.markers)
  assert.ok(frame.y - 3.4 * frame.scale >= 8, 'feet must not extend below the stage')
  assert.ok(frame.scale > 10 && frame.fit === 1, 'close hand still has a visibly sized puppet')
})

test('upright hands use the compact approved pose while tilted hands extend suspension continuously', () => {
  near(hangAmount(0), 0)
  near(hangAmount(Math.PI / 12), 0)
  near(hangAmount(Math.PI / 2), 1)
  near(hangAmount(Math.PI), 1)
  near(hangAmount(-Math.PI / 2), 1)
  const source = {
    x: 400,
    y: 450,
    scale: 180,
    angle: Math.PI / 2,
    side: 1,
    markers: mapping.map((i) => ({ x: 340 + i * 30, y: 455 + i * 3 })),
  }
  const compact = hangFrame(source, 800, 600, 0)
  const hanging = hangFrame(source, 800, 600, 1)
  assert.ok(compact.y - hanging.y > 20, 'sideways pose visibly extends the hanging strings')
  assert.deepEqual(hanging.markers, source.markers)
  const upright = { ...source, angle: 0 }
  assert.deepEqual(hangFrame(upright, 800, 600), hangFrame(upright, 800, 600, 0))
  let prev = hangFrame(upright, 800, 600)
  for (let i = 1; i <= 180; i++) {
    const frame = hangFrame({ ...source, angle: (i * Math.PI) / 180 }, 800, 600)
    assert.ok(Math.abs(frame.y - prev.y) < 5 && Math.abs(frame.scale - prev.scale) < 1)
    assert.ok(frame.y - 3.6 * frame.scale >= 15 - 1e-6)
    assert.deepEqual(frame.markers, source.markers)
    prev = frame
  }
})

// Reproduce a close camera hand whose wrist is nearly at the stage bottom.
test('real-scale close and rotated palms keep fingertips clear and horizontal freefall below hand', () => {
  const width = 1104,
    height = 616
  for (const mirror of [false, true]) {
    const projected = project(read(hand(65, 0.05, 1.8)), 640, 480, width, height, mirror)
    assert.equal(projected.palm.length, 5)
    const wrist = hand(65, 0.05, 1.8)[0]
    const ratio = Math.max(width / 640, height / 480)
    near(projected.palm[0].y, height / 2 + (0.5 - wrist.y) * 480 * ratio)
    near(projected.palm[0].x, width / 2 + (mirror ? -1 : 1) * (wrist.x - 0.5) * 640 * ratio)
    for (const angle of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
      const handFrame = project(read(hand(0, angle, 1.8)), 640, 480, width, height, mirror)
      const min = Math.min(...handFrame.palm.map((p) => p.y), ...handFrame.markers.map((p) => p.y))
      const shift = (delta) => ({
        ...handFrame,
        y: handFrame.y + delta,
        palm: handFrame.palm.map((p) => ({ ...p, y: p.y + delta })),
        markers: handFrame.markers.map((p) => ({ ...p, y: p.y + delta })),
      })
      let previous
      for (let bottom = 300; bottom >= -10; bottom--) {
        const input = shift(bottom - min)
        const frame = hangFrame(input, width, height)
        assert.deepEqual(frame.markers, input.markers)
        if (frame.fit > 0) {
          const top = frame.y + 3.9 * frame.scale
          assert.ok(top < Math.min(...input.markers.map((p) => p.y)) - 5)
          if (angle !== 0) assert.ok(top < bottom - 10)
        }
        if (previous) {
          assert.ok(Math.abs(frame.y - previous.y) < 2)
          assert.ok(Math.abs(frame.scale - previous.scale) < 1)
          assert.ok(Math.abs(frame.fit - previous.fit) < 0.1)
        }
        previous = frame
      }
      if (angle !== 0) assert.equal(previous.fit, 0)
    }
  }
})

test('palm depth yields calibrated forward tilt independent of fingertip curls and mirror', () => {
  function pitchHand(deg, flip = 1) {
    const theta = (deg * Math.PI) / 180
    const points = hand(0, 0, 1, flip)
    const wristY = points[0].y
    return points.map((p) => ({
      x: p.x,
      y: wristY + (p.y - wristY) * Math.cos(theta),
      z: (((wristY - p.y) * 480) / 640) * Math.sin(theta),
    }))
  }
  const tracker = new Tracker()
  for (let i = 0; i < 6; i++) tracker.update(read(pitchHand(0)), i * 33, 0.35)
  assert.ok(tracker.neutralOrientation)
  near(tracker.neutralOrientation.pitch, 0)
  const forward = read(pitchHand(55))
  near(forward.pitch, (55 * Math.PI) / 180)
  assert.equal(orientationAmount(forward, tracker.neutralOrientation), 1)
  const reflected = read(pitchHand(-55, -1))
  assert.equal(orientationAmount(reflected, tracker.neutralOrientation), 1)
  const curled = pitchHand(0)
  curled[20].y += 0.15
  curled[20].z += 0.5
  assert.equal(orientationAmount(read(curled), tracker.neutralOrientation), 0)
  const noDepth = read(hand(0, Math.PI / 2))
  assert.equal(noDepth.pitch, null)
  assert.equal(orientationAmount(noDepth, tracker.neutralOrientation), 1)
})

test('portrait palm-size validation is equivalent for the same pixels in landscape and portrait', () => {
  // A plausible 36px long palm at the same source-pixel scale.
  const original = hand(0, 0, 36 / 92)
  const pixels = original.map((p) => ({ x: p.x * 640, y: p.y * 480 }))
  const source = (width, height) => pixels.map((p) => ({ x: p.x / width, y: p.y / height }))
  assert.ok(measure(source(960, 720), 960, 720))
  assert.ok(measure(source(720, 960), 720, 960))
  const tiny = hand(0, 0, 15 / 92).map((p) => ({ x: (p.x * 640) / 720, y: (p.y * 480) / 960 }))
  assert.equal(measure(tiny, 720, 960), null)
})

test('slow mobile inference keeps valid tracking opaque but true loss remains bounded', () => {
  const tracker = new Tracker()
  const pose = read(hand())
  for (let i = 0; i < 6; i++) {
    tracker.update(pose, i * 200, 0.35)
    if (i > 0) {
      assert.equal(tracker.opacity(i * 200 + 190), 1)
      assert.equal(tracker.recovering, false)
    }
  }
  assert.ok(tracker.neutral)
  assert.equal(tracker.visibilityHold, 320)
  tracker.update(null, 1200, 0.35)
  assert.equal(tracker.tracking, false)
  assert.ok(tracker.opacity(1400) < 1)
  assert.equal(tracker.opacity(1640), 0)
  tracker.update(pose, 1800, 0.35)
  assert.equal(tracker.opacity(1800), 1)
})

test('steady valid palms still calibrate at 600–800ms CPU inference cadence', () => {
  const pose = read(hand())
  for (const interval of [600, 800]) {
    const tracker = new Tracker()
    for (let i = 0; i < 5; i++) tracker.update(pose, i * interval, 0.35)
    assert.ok(tracker.neutral, 'slow valid observations must complete calibration')
    assert.equal(tracker.tracking, true)
    assert.equal(tracker.recovering, false)
    assert.ok(tracker.visibilityHold >= interval && tracker.visibilityHold <= 900)
    assert.equal(tracker.opacity(tracker.lastSeen + interval - 1), 1)
    assert.equal(tracker.opacity(tracker.lastSeen + 1220), 0, 'silent stream still fades')
  }
})

test('slow calibration does not accumulate across empty, switched, or long missing observations', () => {
  const pose = read(hand())
  for (const interval of [600, 800]) {
    const tracker = new Tracker()
    for (let i = 0; i < 3; i++) tracker.update(pose, i * interval, 0.35)
    assert.equal(tracker.stable, 3)
    tracker.update(null, 2 * interval + 50, 0.35)
    assert.equal(tracker.tracking, false)
    assert.equal(tracker.stable, 0)
    assert.equal(tracker.opacity(tracker.lastSeen + 650), 0, 'explicit absence uses ordinary fade')
    for (let i = 3; i <= 6; i++) tracker.update(pose, i * interval, 0.35)
    assert.equal(tracker.stable, 4)
    assert.equal(tracker.neutral, null)
    tracker.update(pose, 7 * interval, 0.35)
    assert.ok(tracker.neutral)

    const opposite = read(hand(0, 0, 1, -1))
    tracker.update(opposite, 7 * interval + 50, 0.35)
    assert.equal(tracker.tracking, false)
    assert.equal(tracker.stable, 0)
    tracker.update(opposite, 7 * interval + 1000, 0.35)
    assert.equal(tracker.neutral, null, 'new hand needs its own calibration')
    assert.equal(tracker.pose.side, -1)
  }

  const tracker = new Tracker()
  for (let i = 0; i < 3; i++) tracker.update(pose, 600 * i, 0.35)
  assert.equal(tracker.stable, 3)
  tracker.update(pose, 2201, 0.35)
  assert.equal(tracker.stable, 1, 'gap over bounded observation continuity resets progress')
  assert.equal(tracker.neutral, null)
})

test('close rear-camera portrait wrist near the bottom still reveals the upright doll; horizontal freefall respects room', () => {
  for (const [width, height] of [
    [390, 420],
    [360, 540],
    [1105, 616],
  ]) {
    const source = {
      x: width * 0.53,
      y: height * 0.38,
      scale: height * 0.32,
      angle: 0,
      side: 1,
      palm: [
        { x: width * 0.53, y: height * 0.12 },
        ...[0.4, 0.48, 0.56, 0.64].map((x) => ({ x: width * x, y: height * 0.56 })),
      ],
      markers: [
        { x: width * 0.25, y: height * 0.6 },
        ...[0.4, 0.48, 0.56, 0.64].map((x) => ({ x: width * x, y: height * 0.76 })),
      ],
    }
    const upright = hangFrame(source, width, height)
    const top = upright.y + 3.9 * upright.scale
    assert.equal(upright.fit, 1, 'upright close palm remains fully visible')
    assert.ok(
      top > source.palm[0].y + height * 0.08,
      'controlled top is above wrist and near lower palm',
    )
    assert.ok(top < Math.min(...source.markers.map((p) => p.y)) - 5)
    assert.ok(upright.y - 3.6 * upright.scale > 0)
    assert.deepEqual(upright.markers, source.markers)
    const horizontal = {
      ...source,
      angle: Math.PI / 2,
      palm: source.palm.map((p, i) => ({ ...p, y: height * (0.3 + i * 0.008) })),
      markers: source.markers.map((p, i) => ({ ...p, y: height * (0.31 + i * 0.008) })),
    }
    const drop = hangFrame(horizontal, width, height)
    assert.ok(drop.y + 3.9 * drop.scale < Math.min(...horizontal.palm.map((p) => p.y)) - 5)
    assert.ok(drop.hangDepth === 1)
    assert.deepEqual(drop.markers, horizontal.markers)
    let previous = hangFrame(source, width, height, 0)
    for (let i = 1; i <= 100; i++) {
      const frame = hangFrame(source, width, height, i / 100)
      assert.ok(Math.abs(frame.y - previous.y) < height * 0.03)
      assert.ok(Math.abs(frame.scale - previous.scale) < 1)
      previous = frame
    }
  }
})

test('close mobile front-camera open and back hands show a usable palm-centered doll despite low thumb or wrist', () => {
  const poses = [
    {
      center: [0.57, 0.65],
      wrist: [0.6, 0.99],
      thumb: [0.06, 0.72],
      fingers: [
        [0.16, 0.32],
        [0.3, 0.22],
        [0.45, 0.25],
        [0.56, 0.35],
      ],
    },
    {
      center: [0.62, 0.53],
      wrist: [0.64, 0.96],
      thumb: [0.26, 0.59],
      fingers: [
        [0.42, 0.23],
        [0.57, 0.13],
        [0.72, 0.16],
        [0.85, 0.23],
      ],
    },
    {
      center: [0.43, 0.62],
      wrist: [0.4, 0.99],
      thumb: [0.82, 0.61],
      fingers: [
        [0.17, 0.38],
        [0.29, 0.23],
        [0.45, 0.25],
        [0.58, 0.34],
      ],
    },
  ]
  for (const [width, height] of [
    [390, 472],
    [360, 435],
  ])
    for (const data of poses) {
      const point = ([x, y]) => ({ x: x * width, y: (1 - y) * height })
      const [wrist, ...knuckles] = [
        data.wrist,
        ...data.fingers.map(([x, y]) => [
          x * 0.75 + data.center[0] * 0.25,
          y * 0.4 + data.center[1] * 0.6,
        ]),
      ].map(point)
      const center = point(data.center)
      const hand = {
        ...center,
        scale: height * 0.42,
        angle: 0,
        side: 1,
        palm: [wrist, ...knuckles],
        markers: [data.thumb, ...data.fingers].map(point),
      }
      const frame = hangFrame(hand, width, height)
      assert.equal(frame.fit, 1)
      assert.ok(frame.scale * 7.5 >= height * 0.3 - 1e-6)
      assert.ok(frame.scale * 7.5 <= height * 0.64 + 1e-6)
      assert.ok(frame.y - 3.6 * frame.scale >= 0)
      assert.ok(frame.y + 3.9 * frame.scale <= height)
      assert.ok(frame.y + 3.9 * frame.scale > hand.y - height * 0.05, 'top stays near palm')
      assert.deepEqual(frame.markers, hand.markers)
      const changed = {
        ...hand,
        markers: hand.markers.map((p, i) => (i ? p : { ...p, y: height * 0.04 })),
      }
      const thumbLow = hangFrame(changed, width, height)
      near(thumbLow.y, frame.y)
      near(thumbLow.scale, frame.scale)
      const mirrorPoint = (p) => ({ ...p, x: width - p.x })
      const mirrored = {
        ...hand,
        x: width - hand.x,
        side: -1,
        angle: -hand.angle,
        palm: hand.palm.map(mirrorPoint),
        markers: hand.markers.map(mirrorPoint),
      }
      const opposite = hangFrame(mirrored, width, height)
      near(opposite.y, frame.y)
      near(opposite.scale, frame.scale)
      near(opposite.x, width - frame.x)
      assert.deepEqual(opposite.markers, mirrored.markers)
      const rot = (p) => ({ x: hand.x - (p.y - hand.y), y: hand.y + (p.x - hand.x) })
      const horizontal = {
        ...hand,
        angle: Math.PI / 2,
        palm: hand.palm.map(rot),
        markers: hand.markers.map(rot),
      }
      const falling = hangFrame(horizontal, width, height)
      if (falling.fit > 0)
        assert.ok(
          falling.y + 3.9 * falling.scale <
            Math.min(...horizontal.palm.map((p) => p.y), ...horizontal.markers.map((p) => p.y)) - 5,
        )
      assert.equal(falling.hangDepth, 1)
      assert.deepEqual(falling.markers, horizontal.markers)
      let previous = frame
      for (let n = 1; n <= 120; n++) {
        const transition = hangFrame(hand, width, height, n / 120)
        assert.ok(Math.abs(transition.y - previous.y) < height * 0.025)
        assert.ok(Math.abs(transition.scale - previous.scale) < 1)
        previous = transition
      }
    }
})

test('close measured palms keep an upright puppet near the palm and a short horizontal hang', () => {
  const width = 1104,
    height = 616
  const uprightFrames = []
  for (const mirror of [false, true]) {
    const landmarks = hand(65, 0, 1.8)
    const projected = project(read(landmarks), 640, 480, width, height, mirror)
    const frame = hangFrame(projected, width, height)
    const wrist = projected.palm[0].y
    const knuckles = projected.palm.slice(1).reduce((sum, point) => sum + point.y, 0) / 4
    const top = frame.y + 3.9 * frame.scale
    assert.equal(frame.fit, 1)
    assert.ok(top > wrist + 20 && top < knuckles - 20, 'upright puppet stays within the palm')
    assert.deepEqual(frame.markers, projected.markers)
    uprightFrames.push(frame)

    const distantThumb = hand(65, 0, 1.8)
    distantThumb[4].y += 0.25
    const shifted = hangFrame(
      project(read(distantThumb), 640, 480, width, height, mirror),
      width,
      height,
    )
    near(shifted.y, frame.y)
    near(shifted.scale, frame.scale)
    assert.notDeepEqual(shifted.markers, frame.markers)
  }
  near(uprightFrames[0].x + uprightFrames[1].x, width)

  const measuredAtAngle = (angle) => {
    const landmarks = hand(65, angle, 0.8).map((point) => ({
      ...point,
      y: point.y - 100 / 480,
    }))
    return project(read(landmarks), 640, 480, width, height, false)
  }
  const horizontal = measuredAtAngle(-Math.PI / 2)
  const dropped = hangFrame(horizontal, width, height)
  const support = Math.min(
    ...horizontal.palm.map((point) => point.y),
    ...horizontal.markers.map((point) => point.y),
  )
  const top = dropped.y + 3.9 * dropped.scale
  assert.equal(dropped.hangDepth, 1)
  assert.ok(
    top < support - 5 && support - top < horizontal.scale * 0.45,
    'horizontal follow-through stays short',
  )
  assert.deepEqual(dropped.markers, horizontal.markers)

  let previous = hangFrame(measuredAtAngle(0), width, height)
  for (let i = 1; i <= 100; i++) {
    const angle = (-Math.PI / 2) * (i / 100)
    const frame = hangFrame(measuredAtAngle(angle), width, height)
    assert.ok(Math.abs(frame.y - previous.y) < 8)
    assert.ok(Math.abs(frame.scale - previous.scale) < 1)
    previous = frame
  }
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Scene, Vector3 } from 'three'
import { buildActor } from '../src/puppet.js'
import { hangFrame } from '../src/tracking.js'
import { poseRig } from '../src/rig.js'
import {
  characters,
  createJesterInteraction,
  jesterHands,
  cue,
  perform,
  recognize,
  resetJesterInteraction,
  resetJesterInput,
  sampleCascade,
  sampleJesterInteraction,
  sampleRobot,
  updateJesterInteraction,
} from '../src/performance.js'
const neutral = Array.from({ length: 5 }, () => ({ x: 0, y: 1 }))
const player = () => ({
  motion: neutral.map(() => ({ x: 0.1, y: 0 })),
  frame: { x: 400, y: 400, angle: 0, scale: 90, side: 1 },
  alpha: 1,
  dynamics: { sway: 0, bob: 0, wobble: 0, nod: 0 },
  started: -Infinity,
  action: '',
  assist: 'Manual',
})
test('character changes retain five finite attachment points and dispose the old rig', () => {
  const scene = new Scene()
  for (const name in characters) {
    const actor = buildActor(scene, name)
    const ends = actor.update(player())
    assert.equal(ends.length, 5)
    assert.ok(ends.every((v) => Number.isFinite(v.length())))
    actor.dispose()
    assert.equal(scene.children.length, 0)
  }
})
test('gestures preserve hand input and assisted motion follows a shared beat', () => {
  const p = player()
  assert.equal(recognize(neutral, neutral), '')
  const bent = neutral.map((pt, i) => (i >= 3 ? { x: 0, y: 0 } : pt))
  assert.equal(recognize(bent, neutral), 'Wave')
  cue(p, 'Wave', 0)
  assert.ok(perform(p, 525))
  assert.ok(p.motion[4].y > 0)
  assert.equal(p.motion[0].x, 0.1)
  assert.equal(perform(p, 1100), false)
  const a = player(),
    b = player()
  a.assist = b.assist = 'Dance'
  for (const p of [a, b]) perform(p, 455)
  assert.deepEqual(a.motion, b.motion)
  assert.notEqual(a.motion[0].y, 0)
})

test('guitar wrists respond to thumb and pinky axes while remaining near the instrument', () => {
  const scene = new Scene()
  const actor = buildActor(scene, 'Guitarist')
  const p = player()
  p.guitar = { chord: 'C' }
  const wrists = () => [
    actor.root.children.at(-11).position.clone(),
    actor.root.children.at(-2).position.clone(),
  ]
  actor.update(p)
  const initial = wrists()
  p.motion[0] = { x: 0.9, y: 0.7 }
  actor.update(p)
  const thumb = wrists()
  assert.ok(thumb[0].distanceTo(initial[0]) > 0.05)
  assert.ok(thumb[0].distanceTo(initial[0]) < 0.3)
  assert.ok(thumb[1].distanceTo(initial[1]) < 0.001)
  p.motion[4] = { x: -0.9, y: 0.7 }
  actor.update(p)
  const pinky = wrists()
  assert.ok(pinky[1].distanceTo(thumb[1]) > 0.05)
  assert.ok(pinky[1].distanceTo(thumb[1]) < 0.3)
  actor.dispose()
})

test('built character rigs hang their real string attachments below fingertips', () => {
  const scene = new Scene()
  for (const name in characters) {
    const actor = buildActor(scene, name)
    for (const side of [-1, 1]) {
      const projected = {
        x: 360,
        y: 430,
        scale: 125,
        angle: Math.PI * 0.85,
        side,
        markers: Array.from({ length: 5 }, (_, i) => ({
          x: 290 + i * 35,
          y: 390 - Math.abs(i - 2) * 12,
        })),
      }
      const p = player()
      p.frame = hangFrame(projected, 720, 600)
      p.preview = false
      p.guitar = { chord: 'G' }
      const ends = actor.update(p)
      assert.ok(
        ends.every((end, i) => end.y < projected.markers[i].y),
        name + ' must hang below every string anchor',
      )
      for (const sway of [-0.38, 0.38]) {
        p.dynamics.sway = sway
        p.dynamics.bob = 0.2
        const swung = actor.update(p)
        assert.ok(
          swung.every((end, i) => end.y < projected.markers[i].y),
          name + ' swing stays below anchors',
        )
      }
    }
    actor.dispose()
  }
})

test('Jester cascade shares a deterministic clock for alternating releases and catches', () => {
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
  const sample = sampleCascade
  const start = sample(0)
  assert.equal(start.balls.length, 3)
  assert.equal(start.balls[0].x, start.hands[0].x)
  assert.equal(start.balls[0].heldBy, null)
  const catchFrame = sample(1200)
  assert.equal(catchFrame.balls[0].heldBy, 1)
  assert.equal(catchFrame.balls[0].x, catchFrame.hands[1].x)
  assert.ok(sample(1350).balls[0].y < catchFrame.balls[0].y)
  const nextThrow = sample(1500)
  assert.equal(nextThrow.balls[0].heldBy, null)
  assert.equal(nextThrow.balls[0].x, nextThrow.hands[1].x)
  assert.equal(sample(2700).balls[0].heldBy, -1)
  assert.deepEqual(sample(3000), start)
  for (let t = 0; t < 3000; t += 5) {
    const { balls, hands } = sample(t)
    const caught = balls.filter((p) => p.heldBy !== null)
    assert.equal(new Set(caught.map((p) => p.heldBy)).size, caught.length)
    for (const p of caught) {
      const hand = hands[p.heldBy === -1 ? 0 : 1]
      assert.ok(Math.abs(p.x - hand.x) < 1e-9)
      assert.ok(Math.abs(p.y - hand.y - 0.43) < 1e-9)
      assert.ok(Math.abs(p.z - hand.z - 0.37) < 1e-9)
    }
    for (let i = 0; i < 3; i++) {
      assert.ok([balls[i].x, balls[i].y, balls[i].z].every(Number.isFinite))
      for (let j = i + 1; j < 3; j++) assert.ok(distance(balls[i], balls[j]) > 0.44)
      assert.ok(distance(balls[i], sample(t + 1).balls[i]) < 0.025)
    }
  }
  // Constant second difference on ballistic y means constant acceleration;
  // horizontal displacement is linear before the catch.
  const [a, b, c, d] = [200, 300, 400, 500].map((t) => sample(t).balls[0])
  assert.ok(Math.abs(a.y - 2 * b.y + c.y - (b.y - 2 * c.y + d.y)) < 1e-9)
  assert.ok(a.y - 2 * b.y + c.y < 0)
  assert.ok(Math.abs(a.x - 2 * b.x + c.x) < 1e-9)
})

test('Jester thumb and pinky release three persistent balls with fixed ballistic catches', () => {
  const neutral = Array.from({ length: 5 }, () => ({ x: 0, y: 0 }))
  const hands = [
    { x: -1, y: 0.5, z: 1.12 },
    { x: 1, y: 0.5, z: 1.12 },
  ]
  const shifted = [
    { x: -0.7, y: 0.8, z: 1.12 },
    { x: 1.5, y: -0.1, z: 1.12 },
  ]
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
  for (const [finger, mapping, ballIndex, targetSide] of [
    [0, [0, 1, 2, 3, 4], 0, 1],
    [4, [0, 1, 2, 3, 4], 1, -1],
    [0, [4, 1, 2, 3, 0], 1, -1],
    [4, [4, 1, 2, 3, 0], 0, 1],
  ]) {
    const interaction = createJesterInteraction()
    assert.equal(updateJesterInteraction(interaction, 0, neutral, neutral, mapping, hands, true), false)
    const moved = neutral.map((point) => ({ ...point }))
    moved[finger].x = 0.4
    assert.equal(updateJesterInteraction(interaction, 20, moved, neutral, mapping, hands, true), false)
    assert.equal(updateJesterInteraction(interaction, 90, moved, neutral, mapping, hands, true), true)
    const flight = interaction.balls[ballIndex].flight
    assert.equal(flight.to, targetSide)
    const mid = sampleJesterInteraction(interaction, 500, hands).balls[ballIndex]
    assert.deepEqual(sampleJesterInteraction(interaction, 500, shifted).balls[ballIndex], mid)
    assert.ok(mid.y > hands[0].y + 0.43)
    const before = sampleJesterInteraction(interaction, 1089, shifted).balls[ballIndex]
    const caught = sampleJesterInteraction(interaction, 1090, shifted)
    assert.equal(caught.balls.length, 3)
    assert.equal(caught.balls[ballIndex].heldBy, targetSide)
    assert.ok(distance(before, caught.balls[ballIndex]) < 0.02)
    assert.ok(distance(flight.target, caught.balls[ballIndex]) < 1e-9)
    assert.ok(distance(caught.hands[targetSide === -1 ? 0 : 1], hands[targetSide === -1 ? 0 : 1]) < 1e-9)
    assert.ok(sampleJesterInteraction(interaction, 1400, shifted).balls.every((p) => p.heldBy !== null))
  }
})

test('Jester rejects jitter, holds, rapid repeats and empty-hand throws; loss only clears input', () => {
  const state = createJesterInteraction()
  const neutral = Array.from({ length: 5 }, () => ({ x: 0, y: 0 }))
  const mapping = [0, 1, 2, 3, 4]
  const hands = [
    { x: -1, y: 0.5, z: 1.12 },
    { x: 1, y: 0.5, z: 1.12 },
  ]
  const sample = (finger, x) =>
    neutral.map((point, i) => ({ x: i === finger ? x : point.x, y: point.y }))
  const read = (t, finger, x) =>
    updateJesterInteraction(state, t, sample(finger, x), neutral, mapping, hands, true)
  read(0, 0, 0)
  for (const t of [20, 40, 60]) assert.equal(read(t, 0, 0.18), false)
  assert.equal(read(80, 2, 0.4), false)
  assert.equal(read(100, 4, 0.4), false)
  assert.equal(read(180, 4, 0.4), true, 'either finger can initiate')
  assert.equal(read(200, 4, 0.4), false)
  assert.equal(read(220, 0, 0.4), false)
  assert.equal(read(290, 0, 0.4), false, 'rapid opposite throw debounced')
  assert.equal(state.balls.filter((b) => b.flight).length, 1)
  resetJesterInput(state)
  assert.equal(read(400, 0, 0.5), false)
  assert.equal(read(500, 0, 0.5), false)
  assert.equal(state.balls.filter((b) => b.flight).length, 1)
  assert.equal(sampleJesterInteraction(state, 1180, hands).balls.length, 3)
  assert.ok(state.balls.every((b) => b.heldBy === -1))
  read(1300, 4, 0)
  assert.equal(read(1320, 4, 0.5), false)
  assert.equal(read(1400, 4, 0.5), false, 'empty hand cannot throw')
  read(1500, 0, 0)
  read(1520, 0, 0.45)
  assert.equal(read(1600, 0, 0.45), true)
  assert.equal(state.balls.filter((b) => b.flight).length, 1)
  resetJesterInteraction(state)
  assert.deepEqual(
    state.balls.map((b) => b.heldBy),
    [-1, 1, -1],
  )
})

test('live Jester wrist targets retain finite arm reach and keep held props separated at extreme controls', () => {
  const state = createJesterInteraction()
  for (const x of [-2, -1, 0, 1, 2])
    for (const y of [-2, 0, 2]) {
      const motion = Array.from({ length: 5 }, () => ({ x: 0, y: 0 }))
      motion[0] = { x, y }
      motion[4] = { x: -x, y }
      const hands = jesterHands(poseRig(motion, false, { sway: 0.38, bob: -0.2 }))
      assert.ok(hands[0].x <= -0.75 && hands[1].x >= 0.75)
      for (const [i, hand] of hands.entries()) {
        const shoulder = i === 0 ? -0.55 : 0.55
        assert.ok(Math.hypot(hand.x - shoulder, hand.y - 0.47, hand.z) <= 1.85 + 1e-9)
      }
      const { balls } = sampleJesterInteraction(state, 0, hands)
      for (let i = 0; i < 3; i++)
        for (let j = i + 1; j < 3; j++)
          assert.ok(
            Math.hypot(balls[i].x - balls[j].x, balls[i].y - balls[j].y, balls[i].z - balls[j].z) > 0.38,
          )
    }
})

test('Jester props follow the real rig and are hidden without the character act', () => {
  const scene = new Scene()
  const actor = buildActor(scene, 'Jester')
  const p = player()
  p.preview = true
  const balls = actor.root.children.filter((node) => node.name.startsWith('juggle-ball-'))
  assert.equal(balls.length, 3)
  assert.equal(actor.update(p).length, 5)
  assert.ok(balls.every((ball) => !ball.visible))
  p.specialtyTime = 475
  const ends = actor.update(p)
  assert.ok(balls.every((ball) => ball.visible && Number.isFinite(ball.position.length())))
  assert.equal(ends.length, 5)
  const before = balls[0].position.clone()
  p.specialtyTime = 600
  actor.update(p)
  assert.ok(balls[0].position.distanceTo(before) > 0.2)
  // A held ball stays attached to the rig's actual wrist pin under scale,
  // reflection, and tilt, not merely a separate animated sprite.
  for (const [scale, side, angle] of [
    [30, 1, 0],
    [90, -1, 0.3],
    [130, 1, -0.45],
  ]) {
    Object.assign(p.frame, { scale, side, angle })
    for (let t = 1200; t < 1500; t += 15) {
      p.specialtyTime = t
      const pins = actor.update(p)
      const ball = balls[0].getWorldPosition(new Vector3()).multiplyScalar(100)
      assert.ok(ball.distanceTo(pins[4]) < scale * 0.62)
      assert.ok(ball.distanceTo(pins[4]) > scale * 0.15)
    }
  }
  p.specialtyTime = null
  actor.update(p)
  assert.ok(balls.every((ball) => !ball.visible))
  p.preview = false
  p.specialtyTime = 475
  actor.update(p)
  assert.ok(
    balls.every((ball) => !ball.visible),
    'camera-on rendering cannot start the demo cascade',
  )
  actor.dispose()
  const robot = buildActor(scene, 'Robot')
  assert.ok(!robot.root.children.some((node) => node.name.startsWith('juggle-ball-')))
  robot.dispose()
})

test('robot has held servo poses and transitions only when its act is enabled', () => {
  assert.deepEqual(sampleRobot(140), sampleRobot(240))
  assert.notDeepEqual(sampleRobot(250), sampleRobot(400))
  const p = player()
  p.character = 'Robot'
  const before = structuredClone(p.motion)
  assert.equal(perform(p, 200), false)
  assert.deepEqual(p.motion, before)
  p.specialtyStarted = 0
  assert.equal(perform(p, 200), true)
  assert.notDeepEqual(p.motion, before)
  p.specialtyStarted = null
  p.motion = structuredClone(before)
  assert.equal(perform(p, 200), false)
  assert.deepEqual(p.motion, before)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { folkBeatMs } from '../src/folk-track.js'
import { Scene, Vector3 } from 'three'
import { buildActor } from '../src/puppet.js'
import { hangFrame } from '../src/tracking.js'
import { poseRig } from '../src/rig.js'
import {
  characters,
  autoDanceEligible,
  createJesterInteraction,
  jesterHands,
  cue,
  perform,
  recognize,
  resetJesterInteraction,
  resetJesterInput,
  sampleCascade,
  sampleGuitarGesture,
  sampleFolkDance,
  folkExpression,
  FolkClock,
  DuoMotionGate,
  GreetingGate,
  SoloResponseGate,
  MobileDanceGate,
  sampleStreetDance,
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

test('all built-in actors use the larger palm-centered desktop frame, including both Duo performers', () => {
  const width = 1104
  const height = 616
  const point = ([x, y]) => ({ x: width * x, y: height * (1 - y) })
  const source = {
    ...point([0.67, 0.53]),
    scale: height * 0.38,
    angle: 0,
    side: 1,
    palm: [
      [0.68, 0.85],
      [0.54, 0.39],
      [0.62, 0.35],
      [0.71, 0.34],
      [0.8, 0.4],
    ].map(point),
    markers: [
      [0.33, 0.44],
      [0.5, 0.15],
      [0.6, 0.07],
      [0.72, 0.09],
      [0.84, 0.15],
    ].map(point),
  }
  const scene = new Scene()
  for (const name in characters) {
    const actor = buildActor(scene, name)
    const p = player()
    p.preview = false
    // The two default Duo characters also occupy separate mirrored hands.
    const hand =
      name === 'Kathputli'
        ? {
            ...source,
            x: width - source.x,
            side: -1,
            palm: source.palm.map((pt) => ({ ...pt, x: width - pt.x })),
            markers: source.markers.map((pt) => ({ ...pt, x: width - pt.x })),
          }
        : source
    p.frame = hangFrame(hand, width, height)
    p.guitar = { chord: 'G' }
    assert.equal(p.frame.fit, 1)
    assert.ok(p.frame.scale * 7.5 > height * 0.48)
    const top = p.frame.y + 3.9 * p.frame.scale
    assert.ok(top > hand.y && top < height * 0.6)
    assert.equal(actor.update(p).length, 5)
    assert.ok(Math.abs(actor.root.scale.y - p.frame.scale / 100) < 1e-9)
    assert.ok(Math.abs(actor.root.position.x - p.frame.x / 100) < 1e-9)
    assert.ok(Math.abs(actor.root.position.y - p.frame.y / 100) < 1e-9)
    assert.equal(Math.sign(actor.root.scale.x), hand.side)
    const rot = (pt) => ({ x: hand.x - (pt.y - hand.y), y: hand.y + (pt.x - hand.x) })
    const horizontal = {
      ...hand,
      angle: Math.PI / 2,
      palm: hand.palm.map(rot),
      markers: hand.markers.map(rot),
    }
    p.frame = hangFrame(horizontal, width, height)
    actor.update(p)
    if (p.frame.fit > 0)
      assert.ok(
        p.frame.y + 3.9 * p.frame.scale <
          Math.min(...horizontal.palm.map((pt) => pt.y), ...horizontal.markers.map((pt) => pt.y)) - 5,
      )
    actor.dispose()
  }
})

test('Duo default auto dance follows each tracked hand independently and keeps other modes manual', () => {
  const a = player(),
    b = player()
  a.character = 'Kathputli'
  b.character = 'Folk Dancer'
  a.index = 0
  b.index = 1
  a.assist = b.assist = 'Auto dance'
  const motion = (p) => p.motion.map((v) => ({ ...v }))
  const initial = motion(a)
  const tracked = { duo: true, tracked: true, motionActive: true }
  const lost = { duo: true, tracked: false }
  assert.equal(perform(a, 100, tracked), true)
  assert.deepEqual(a.motion, initial, 'tracking starts with no pose jump')
  assert.equal(perform(b, 100, lost), false)
  assert.deepEqual(b.motion, initial)
  assert.equal(perform(a, 400, tracked), true)
  assert.notDeepEqual(a.motion, initial)
  assert.equal(perform(b, 400, tracked), true)
  assert.deepEqual(b.motion, initial)
  a.motion = motion(player())
  b.motion = motion(player())
  perform(a, 700, { ...tracked, beatMs: folkBeatMs })
  perform(b, 700, { ...tracked, beatMs: folkBeatMs })
  assert.ok(a.motion[0].y > a.motion[4].y, 'lead lifts left arm')
  assert.ok(b.motion[4].y > b.motion[0].y, 'partner answers with right arm')
  assert.ok(a.motion[1].y > a.motion[3].y && b.motion[3].y > b.motion[1].y)
  assert.equal(a.frame.x, 400)
  assert.equal(b.frame.x, 400)
  assert.equal(a.frame.y, 400)
  assert.equal(b.frame.y, 400)
  b.motion = motion(player())
  assert.equal(perform(b, 800, lost), true, 'loss holds the last pose before fading')
  b.motion = motion(player())
  assert.equal(perform(b, 980, lost), false)
  assert.deepEqual(b.motion, initial)
  assert.equal(perform(b, 1000, tracked), true)
  assert.deepEqual(b.motion, initial, 'reacquisition eases in again')
  a.motion = motion(player())
  assert.equal(perform(a, 900, { duo: false, tracked: true }), false)
  assert.deepEqual(a.motion, initial)
  a.assist = 'Manual'
  assert.equal(perform(a, 1000, tracked), false)
  a.assist = 'Dance'
  assert.equal(perform(a, 1100, lost), true, 'explicit rehearsal dance remains available')
  const authored = player()
  authored.assist = 'Auto dance'
  authored.character = 'Kathputli'
  authored.animation = { active: true }
  assert.equal(autoDanceEligible(authored, tracked), false)
  assert.equal(perform(authored, 1100, tracked), false)
  const robot = player()
  robot.character = 'Robot'
  robot.assist = 'Auto dance'
  assert.equal(perform(robot, 1100, tracked), false, 'other characters are not auto-danced')
})

test('Duo folk motion follows the audio downbeat while preserving separate palm anchors and finger input', () => {
  const width = 1105,
    height = 616
  const cast = [0.3, 0.81].map((x, index) => {
    const pt = ([x, y]) => ({ x: x * width, y: (1 - y) * height })
    const source = {
      ...pt([x, 0.43]),
      scale: height * 0.28,
      angle: 0,
      side: 1,
      palm: [
        [x, 0.63],
        [x - 0.05, 0.33],
        [x - 0.02, 0.31],
        [x + 0.02, 0.31],
        [x + 0.05, 0.35],
      ].map(pt),
      markers: [
        [x - 0.11, 0.46],
        [x - 0.05, 0.19],
        [x - 0.01, 0.13],
        [x + 0.03, 0.15],
        [x + 0.07, 0.21],
      ].map(pt),
    }
    const p = player()
    p.character = index ? 'Folk Dancer' : 'Kathputli'
    p.index = index
    p.assist = 'Auto dance'
    p.folkState = null
    p.frame = hangFrame(source, width, height)
    return p
  })
  const [a, b] = cast
  assert.ok(a.frame.x + 2.8 * a.frame.scale < b.frame.x - 2.8 * b.frame.scale)
  for (const p of cast) {
    const initialFrame = { ...p.frame }
    perform(p, 0, { duo: true, tracked: true, motionActive: true, beatMs: 0 })
    p.motion = player().motion
    p.motion[0].y = 0.3
    perform(p, 1000 + 200 * p.index, {
      duo: true,
      tracked: true,
      motionActive: true,
      beatMs: folkBeatMs,
    })
    assert.deepEqual(p.frame, initialFrame)
    assert.ok(p.frame.scale * 7.5 > height * 0.45)
    assert.ok(p.motion[0].y > 0, 'manual finger input retained over rhythmic motion')
  }
  assert.ok(
    a.motion[1].y > a.motion[3].y && b.motion[3].y > b.motion[1].y,
    'common beat alternates their steps',
  )
})

test('guitar note animates a single alternating pick and fret press then returns to the instrument', () => {
  const guitar = { chord: 'C', lastEvent: 'C4', lastHit: 100, velocity: 0.8, hits: 1 }
  const start = sampleGuitarGesture(guitar, 100)
  const peak = sampleGuitarGesture(guitar, 150)
  assert.ok(peak.pickY < -0.2 && peak.pickZ < 0 && peak.fretZ < 0)
  assert.ok(sampleGuitarGesture({ ...guitar, hits: 2 }, 150).pickY > 0.2)
  assert.ok(sampleGuitarGesture({ ...guitar, lastEvent: 'C' }, 150).pickY < peak.pickY)
  assert.deepEqual(sampleGuitarGesture(guitar, 265), start)
  for (let t = 101; t < 265; t++) {
    const prev = sampleGuitarGesture(guitar, t - 1)
    const next = sampleGuitarGesture(guitar, t)
    assert.ok(Math.abs(next.pickY - prev.pickY) < 0.009)
    assert.ok(next.pickY <= 0, 'return never creates an unintended second strum')
  }
  assert.ok(Math.abs(sampleGuitarGesture(guitar, 225).pickY) < 0.08, 'near settled at next normal note')
  const scene = new Scene()
  const actor = buildActor(scene, 'Guitarist')
  const p = player()
  p.guitar = guitar
  p.now = 100
  actor.update(p)
  const wrists = () => [
    actor.root.children.at(-11).position.clone(),
    actor.root.children.at(-2).position.clone(),
  ]
  const rest = wrists()
  p.now = 150
  actor.update(p)
  const moving = wrists()
  assert.ok(moving[0].distanceTo(rest[0]) > 0.13)
  assert.ok(moving[1].distanceTo(rest[1]) > 0.045)
  assert.ok(moving[0].distanceTo(rest[0]) < 0.4)
  assert.ok(moving[1].distanceTo(rest[1]) < 0.2)
  p.now = 265
  actor.update(p)
  wrists().forEach((w, i) => assert.ok(w.distanceTo(rest[i]) < 1e-9))
  actor.dispose()
})

test('folk phrases are intentional, mirrored in stage space, continuous and bounded', () => {
  for (const character of ['Kathputli', 'Folk Dancer']) {
    const counts = character === 'Kathputli' ? 16 : 8
    const cycle = counts * folkBeatMs
    const poses = Array.from({ length: counts }, (_, i) => sampleFolkDance(i * folkBeatMs, character))
    assert.ok(new Set(poses.map((p) => JSON.stringify(p.limbs))).size >= counts - 1)
    assert.deepEqual(sampleFolkDance(cycle, character), poses[0])
    assert.deepEqual(sampleFolkDance(16 * folkBeatMs, character), poses[0])
    if (character === 'Kathputli') {
      assert.notDeepEqual(poses[8], poses[0])
      assert.ok(poses[15].limbs.every(([, y]) => y <= 0.1))
    }
    assert.ok(poses[1].limbs[0][1] > 0.4, 'raised arm at count two')
    assert.ok(poses[2].limbs[0][1] > 0.3 && poses[2].limbs[4][1] > 0.3, 'paired raised-arm accent')
    assert.ok(
      poses[7].limbs.every(([, y]) => y <= 0.1),
      'resolved count eight',
    )
    let previous = sampleFolkDance(0, character)
    for (let t = 1; t <= cycle; t += 5) {
      const p = sampleFolkDance(t, character)
      p.limbs.forEach(([x, y], i) => {
        assert.ok(Math.hypot(x - previous.limbs[i][0], y - previous.limbs[i][1]) < 0.015)
      })
      const rig = poseRig(
        p.limbs.map(([x, y]) => ({ x, y })),
        false,
        p,
        true,
      )
      for (const i of [0, 1, 3, 4]) {
        const { start, joint, end } = rig.limbs[i]
        const length = i === 0 || i === 4 ? 0.94 : 0.97
        assert.ok(Math.abs(start.distanceTo(joint) - length) < 1e-8)
        assert.ok(Math.abs(end.distanceTo(joint) - length) < 1e-8)
      }
      previous = p
    }
    const stage = (p, side) => (side === 1 ? p.limbs : [...p.limbs].reverse().map(([x, y]) => [-x, y]))
    for (const [leftSide, rightSide] of [
      [1, -1],
      [-1, 1],
      [1, 1],
      [-1, -1],
    ]) {
      const a = stage(sampleFolkDance(folkBeatMs, character, 0, leftSide), leftSide)
      const b = stage(sampleFolkDance(folkBeatMs, character, 1, rightSide), rightSide)
      assert.ok(a[0][1] > a[4][1] && b[4][1] > b[0][1])
      assert.ok(a[1][1] > a[3][1] && b[3][1] > b[1][1])
    }
  }
  assert.notDeepEqual(
    sampleFolkDance(folkBeatMs, 'Kathputli'),
    sampleFolkDance(folkBeatMs, 'Folk Dancer'),
  )
})

test('folk dance holds distinct silhouettes after the accent and keeps monotonic phase during silence', () => {
  const clock = new FolkClock()
  assert.equal(clock.sample(9123), 0)
  assert.equal(clock.sample(10023), 900)
  assert.equal(clock.sample(10457), 1334)
  assert.equal(clock.sample(10450), 1334)
  assert.equal(clock.sample(11123), 2000)
  clock.reset()
  assert.equal(clock.sample(12000), 0)
  const posed = sampleFolkDance(folkBeatMs * 0.75, 'Kathputli')
  const held = sampleFolkDance(folkBeatMs * 0.9, 'Kathputli')
  assert.deepEqual(posed.limbs, held.limbs)
  assert.deepEqual(posed.bob, held.bob)
  assert.ok(sampleFolkDance(folkBeatMs * 0.21, 'Kathputli').bob > sampleFolkDance(0, 'Kathputli').bob)
})

test('Duo loss holds and eases a visible pose with no snap while the healthy partner keeps its beat', () => {
  const scene = new Scene()
  const actor = buildActor(scene, 'Kathputli')
  const a = player()
  a.character = 'Kathputli'
  a.assist = 'Auto dance'
  a.index = 0
  a.preview = false
  a.frame = { x: 330, y: 180, scale: 42, side: -1, angle: 0 }
  const peer = player()
  peer.character = 'Folk Dancer'
  peer.assist = 'Auto dance'
  peer.index = 1
  peer.frame = { ...a.frame, x: 800, side: 1 }
  const sample = (p, now, tracked) => {
    p.motion = player().motion
    p.dynamics = player().dynamics
    perform(p, now, { duo: true, tracked, motionActive: tracked, beatMs: now })
  }
  let previous
  let maxStep = 0
  for (let now = 0; now <= 1400; now += 10) {
    const tracked = now < 610 || (now >= 700 && now < 1000) || now >= 1200
    sample(a, now, tracked)
    sample(peer, now, true)
    const ends = actor.update(a).map((v) => v.clone())
    if (previous && now >= 610) {
      maxStep = Math.max(maxStep, ...ends.map((v, i) => v.distanceTo(previous[i])))
    }
    const expected = sampleFolkDance(now, 'Folk Dancer', 1, 1)
    if (now >= 220)
      assert.ok(
        Math.abs(peer.dynamics.sway - expected.sway) < 1e-9,
        'healthy peer maintains phrase during silence',
      )
    previous = ends
  }
  assert.ok(maxStep < 13, '10ms dropout/recovery displacement should remain small, got ' + maxStep)
  actor.dispose()
})

test('roomier Duo stages amplify arm and step accents without changing beat, anchors or bone lengths', () => {
  assert.equal(folkExpression(390, 844), 0)
  assert.equal(folkExpression(844, 310), 0)
  assert.equal(folkExpression(768, 600), 1)
  assert.equal(folkExpression(1104, 616), 1)
  assert.ok(folkExpression(640, 500) > 0 && folkExpression(640, 500) < 1)
  const beat = folkBeatMs
  for (const character of ['Kathputli', 'Folk Dancer']) {
    const base = sampleFolkDance(beat, character, 0, -1, 0)
    const wide = sampleFolkDance(beat, character, 0, -1, 1)
    assert.ok(
      Math.max(...[0, 4].map((i) => wide.limbs[i][1])) >
        Math.max(...[0, 4].map((i) => base.limbs[i][1])) * 1.15,
    )
    assert.ok(
      Math.max(...[1, 3].map((i) => wide.limbs[i][1])) >
        Math.max(...[1, 3].map((i) => base.limbs[i][1])) * 1.1,
    )
    for (let i = 0; i <= 8; i++) {
      const pose = sampleFolkDance(i * beat, character, 0, -1, 1)
      const rig = poseRig(
        pose.limbs.map(([x, y]) => ({ x, y })),
        false,
        pose,
        true,
      )
      for (const j of [0, 1, 3, 4]) {
        const { start, joint, end } = rig.limbs[j]
        const length = j === 0 || j === 4 ? 0.94 : 0.97
        assert.ok(Math.abs(start.distanceTo(joint) - length) < 1e-8)
        assert.ok(Math.abs(end.distanceTo(joint) - length) < 1e-8)
      }
    }
    assert.deepEqual(
      sampleFolkDance(16 * beat, character, 0, -1, 1),
      sampleFolkDance(0, character, 0, -1, 1),
    )
  }
})

test('Street Star greeting occurs once per stable open hand and never interrupts existing cues', () => {
  const gate = new GreetingGate()
  const ready = { tracked: true, open: true, allowed: true }
  assert.equal(gate.update(0, { ...ready, tracked: false }), false)
  assert.equal(gate.update(50, { ...ready, open: false }), false)
  assert.equal(gate.update(100, ready), true)
  for (let now = 130; now < 1000; now += 30) assert.equal(gate.update(now, ready), false)
  assert.equal(gate.update(1100, { ...ready, tracked: false }), false)
  assert.equal(gate.update(1200, ready), false, 'brief dropout does not greet again')
  assert.equal(gate.update(2199, { ...ready, tracked: false }), false)
  assert.equal(gate.update(2200, { ...ready, open: false }), false, 'reacquisition waits for open hand')
  assert.equal(gate.update(2250, ready), true)
  assert.equal(
    gate.update(3400, { ...ready, allowed: false }),
    false,
    'authored or explicit action consumes greeting',
  )
  assert.equal(gate.update(3500, ready), false)
  const p = player()
  p.character = 'Street Star'
  cue(p, 'Wave', 0)
  const original = p.motion[0].x
  assert.equal(perform(p, 525), true)
  assert.equal(p.motion[0].x, original, 'greeting layers onto mapped motion rather than replacing it')
})

test('Duo movement gate activates on deliberate finger or palm changes, never idle tracking or held poses', () => {
  const gate = new DuoMotionGate()
  const neutral = {
    x: 300,
    y: 250,
    scale: 100,
    angle: 0,
    local: Array.from({ length: 5 }, () => ({ x: 0, y: 0 })),
  }
  assert.equal(gate.update(0, neutral), false)
  for (let now = 50; now <= 500; now += 50) {
    const jitter = { ...neutral, x: neutral.x + (now % 100 ? 2 : -2) }
    assert.equal(gate.update(now, jitter), false)
  }
  const moved = { ...neutral, local: neutral.local.map((pt, i) => (i === 1 ? { x: 0.18, y: 0 } : pt)) }
  assert.equal(gate.update(550, moved), true)
  for (let now = 600; now <= 1200; now += 50) assert.equal(gate.update(now, moved), true)
  assert.equal(gate.update(1250, moved), false, 'stationary hold stops response')
  assert.equal(gate.update(1300, { ...moved, x: 318 }), true)
  assert.equal(gate.update(1350, null), false)
  assert.equal(gate.update(1400, { ...moved, x: 400 }), false, 'reacquisition is a baseline')
  assert.equal(gate.update(1450, { ...moved, x: 400, angle: 0.2 }), true)
  const p = player()
  p.character = 'Kathputli'
  p.assist = 'Auto dance'
  const initial = p.motion.map((v) => ({ ...v }))
  assert.equal(perform(p, 0, { duo: true, tracked: true, motionActive: false }), false)
  assert.deepEqual(p.motion, initial)
  assert.equal(perform(p, 10, { duo: true, tracked: true, motionActive: true }), true)
  assert.equal(perform(p, 230, { duo: true, tracked: true, motionActive: true }), true)
  assert.notDeepEqual(p.motion, initial)
  p.motion = player().motion
  assert.equal(perform(p, 240, { duo: true, tracked: true, motionActive: false }), true, 'eases to idle')
  p.motion = player().motion
  assert.equal(perform(p, 420, { duo: true, tracked: true, motionActive: false }), false)
  assert.deepEqual(p.motion, initial)
})

test('Solo recognizes deliberate no and yes reversals but not motion jitter, holds or reacquisition', () => {
  const neutral = { x: 300, y: 250, scale: 100, angle: 0, open: true }
  const gate = new SoloResponseGate()
  assert.equal(gate.update(0, neutral), '')
  for (let t = 20; t <= 200; t += 20)
    assert.equal(gate.update(t, { ...neutral, x: 300 + (t % 40 === 0 ? 3 : -3) }), '')
  assert.equal(gate.update(300, { ...neutral, x: 335 }), '')
  assert.equal(gate.update(500, neutral), 'Shake')
  assert.equal(gate.update(600, neutral), '')
  assert.equal(gate.update(700, { ...neutral, x: 340 }), '')
  assert.equal(gate.update(900, neutral), '')
  assert.equal(gate.update(1800, null), '')
  assert.equal(gate.update(1900, { ...neutral, x: 500 }), '', 'reacquisition not a cue')
  assert.equal(gate.update(2000, { ...neutral, x: 500, y: 285 }), '')
  assert.equal(gate.update(2200, { ...neutral, x: 500 }), 'Nod')
  const roll = new SoloResponseGate()
  roll.update(0, neutral)
  assert.equal(roll.update(150, { ...neutral, angle: 0.35 }), '')
  assert.equal(roll.update(300, neutral), 'Shake')
  const suppressed = new SoloResponseGate()
  suppressed.update(0, neutral)
  suppressed.update(200, { ...neutral, x: 340 })
  assert.equal(suppressed.update(400, neutral, false), '')
  assert.equal(suppressed.update(500, neutral), '')
  const p = player()
  p.character = 'Street Star'
  cue(p, 'Shake', 0)
  const manual = p.motion[0].x
  perform(p, 150)
  assert.ok(p.motion[2].x > 0.3)
  assert.equal(p.motion[0].x, manual)
  assert.equal(perform(p, 1100), false)
})

test('phone Solo dance requires stable high-confidence left hand and stops on loss or mode change', () => {
  const gate = new MobileDanceGate()
  const left = { hand: 0, confidence: 0.98, open: true },
    right = { hand: 1, confidence: 0.98, open: true }
  assert.equal(gate.update(0, right), false)
  assert.equal(gate.update(100, left), false)
  assert.equal(gate.update(200, { ...left, confidence: 0.4 }), false)
  assert.equal(gate.update(300, left), false)
  assert.equal(gate.update(400, left), false)
  assert.equal(gate.update(500, left), true)
  assert.equal(gate.update(540, right), true, 'brief classifier ambiguity does not flicker')
  assert.equal(gate.update(650, right), false)
  assert.equal(gate.update(700, left), false)
  assert.equal(gate.update(800, left), false)
  assert.equal(gate.update(900, left), true)
  assert.equal(gate.update(920, null), false)
  assert.equal(gate.update(1000, left, false), false)
  assert.equal(gate.active(1000), false)
  const p = player()
  p.character = 'Street Star'
  const initial = p.motion.map((v) => ({ ...v }))
  assert.equal(perform(p, 0, { phoneSolo: false, popActive: true }), false)
  assert.deepEqual(p.motion, initial)
  assert.equal(perform(p, 10, { phoneSolo: true, popActive: true, popBeatMs: 0 }), true)
  p.motion = player().motion
  assert.equal(perform(p, 230, { phoneSolo: true, popActive: true, popBeatMs: 600 }), true)
  assert.notDeepEqual(p.motion, initial)
  p.motion = player().motion
  assert.equal(perform(p, 240, { phoneSolo: true, popActive: false }), true)
  p.motion = player().motion
  assert.equal(perform(p, 420, { phoneSolo: true, popActive: false }), false)
  assert.deepEqual(p.motion, initial)
  assert.deepEqual(sampleStreetDance(0), sampleStreetDance(4800))
  assert.deepEqual(sampleStreetDance(0), sampleStreetDance(9600))
  assert.notDeepEqual(sampleStreetDance(600), sampleStreetDance(1200))
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three'
import { buildActor } from '../src/puppet.js'
import { hangFrame } from '../src/tracking.js'
import { characters, cue, perform, recognize, sampleCascade, sampleRobot } from '../src/performance.js'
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

test('Jester cascade alternates catches with three finite, staggered balls', () => {
  const left = { x: -2, y: 0, z: 0.25 }
  const right = { x: 2, y: 0, z: 0.25 }
  const sample = (t) => sampleCascade(t, left, right)
  assert.equal(sample(0).length, 3)
  assert.equal(sample(0)[0].x, left.x)
  assert.equal(sample(950)[0].x, right.x)
  assert.equal(sample(1200)[0].x, right.x)
  assert.equal(sample(1350)[0].x, right.x)
  assert.equal(sample(2300)[0].x, left.x)
  assert.ok(sample(475)[0].y > left.y + 2)
  for (let t = 0; t < 2700; t += 17) {
    assert.ok(sample(t).every((p) => Object.values(p).every(Number.isFinite)))
  }
  assert.deepEqual(sample(2700), sample(0))
})

test('Jester props follow the real rig and are hidden without the character act', () => {
  const scene = new Scene()
  const actor = buildActor(scene, 'Jester')
  const p = player()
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
  p.specialtyTime = null
  actor.update(p)
  assert.ok(balls.every((ball) => !ball.visible))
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

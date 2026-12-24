import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  capturePose,
  createSequence,
  keyframeTime,
  parseSequence,
  sampleSequence,
  sequenceDuration,
} from '../src/animation.js'

const player = {
  character: 'Street Star',
  frame: {
    x: 320,
    y: 240,
    scale: 48,
    angle: 0,
    side: 1,
    markers: Array.from({ length: 5 }, (_, i) => ({ x: 100 + i * 10, y: 80 + i * 10 })),
  },
  motion: Array.from({ length: 5 }, (_, i) => ({ x: i / 10, y: -i / 10 })),
  dynamics: { sway: 0.1, bob: -0.1, wobble: 0.02, nod: 0.04 },
}

test('pose snapshots normalize stage coordinates and restore at a new size', () => {
  const pose = capturePose(player, 640, 480)
  const sequence = createSequence(player.character)
  sequence.keyframes.push(pose)
  const restored = sampleSequence(sequence, 0, 1280, 720)
  assert.equal(restored.frame.x, 640)
  assert.equal(restored.frame.y, 360)
  assert.equal(restored.frame.scale, 72)
  assert.deepEqual(restored.motion, player.motion)
  assert.equal(restored.frame.markers[0].x, 200)
  assert.deepEqual(restored.secondary, player.dynamics)
})

test('keyframe sampling eases transforms and follows the shortest root rotation', () => {
  const first = capturePose(player, 640, 480)
  const second = structuredClone(first)
  first.root.x = 0.2
  first.root.angle = (179 * Math.PI) / 180
  first.durationMs = 1000
  second.root.x = 0.8
  second.root.angle = (-179 * Math.PI) / 180
  second.motion[0] = { x: 1, y: -1 }
  second.secondary.bob = 0.5
  const sequence = { version: 1, character: player.character, keyframes: [first, second] }
  assert.equal(sequenceDuration(sequence), 1000)
  assert.equal(keyframeTime(sequence, 1), 1000)
  const start = sampleSequence(sequence, 0, 640, 480)
  const middle = sampleSequence(sequence, 500, 640, 480)
  const end = sampleSequence(sequence, 1000, 640, 480)
  assert.equal(start.frame.x, 128)
  assert.equal(middle.frame.x, 320)
  assert.ok(Math.abs(Math.abs(middle.frame.angle) - Math.PI) < 1e-6)
  assert.equal(middle.motion[0].x, 0.5)
  assert.ok(Math.abs(middle.secondary.bob - 0.2) < 1e-12)
  assert.equal(end.frame.x, 512)
  assert.equal(end.frame.angle, second.root.angle)
  assert.equal(sampleSequence(sequence, 1000, 640, 480).frame.x, end.frame.x)
})

test('sequence import rejects malformed and unsupported data explicitly', () => {
  assert.throws(() => parseSequence('{'), /not valid JSON/)
  assert.throws(() => parseSequence('{"version":2}'), /version is not supported/)
  const sequence = createSequence('Street Star')
  sequence.keyframes.push(capturePose(player, 640, 480))
  const data = JSON.parse(JSON.stringify(sequence))
  data.keyframes[0].motion.pop()
  assert.throws(() => parseSequence(JSON.stringify(data)), /five points/)
  data.keyframes[0].motion = Array(5).fill({ x: 0, y: 0 })
  data.keyframes[0].root.scale = 0
  assert.throws(() => parseSequence(JSON.stringify(data)), /invalid root transform/)
  assert.equal(parseSequence(JSON.stringify(sequence)).keyframes.length, 1)
})

test('sequence import rejects absurd finite pose values before interpolation or rendering', () => {
  const valid = capturePose(player, 640, 480)
  const paths = [
    ['root', 'x'],
    ['root', 'y'],
    ['root', 'scale'],
    ['root', 'angle'],
    ['markers', 0, 'x'],
    ['markers', 4, 'y'],
    ['motion', 1, 'x'],
    ['motion', 3, 'y'],
    ['secondary', 'sway'],
    ['secondary', 'bob'],
    ['secondary', 'wobble'],
    ['secondary', 'nod'],
  ]
  const set = (frame, path, value) => {
    const owner = path.slice(0, -1).reduce((object, key) => object[key], frame)
    owner[path.at(-1)] = value
  }
  for (const path of paths) {
    // The original boundary accepted opposite 1e308 values because each
    // endpoint was finite; subtraction and interpolation then overflowed.
    const a = structuredClone(valid),
      b = structuredClone(valid)
    set(a, path, 1e308)
    set(b, path, -1e308)
    assert.throws(
      () =>
        parseSequence(JSON.stringify({ version: 1, character: player.character, keyframes: [a, b] })),
      /outside the supported range|invalid root transform/,
      path.join('.'),
    )
  }
  const excessiveScale = structuredClone(valid)
  excessiveScale.root.scale = Number.MIN_VALUE
  assert.throws(
    () =>
      parseSequence(
        JSON.stringify({ version: 1, character: player.character, keyframes: [excessiveScale] }),
      ),
    /invalid root transform/,
  )
  const enormous = JSON.stringify({
    version: 1,
    character: player.character,
    keyframes: [valid],
  }).replace('"scale":0.1', '"scale":1e309')
  assert.throws(() => parseSequence(enormous), /non-finite/)
})

test('offscreen markers, large poses and wrapped angles still roundtrip and interpolate safely', () => {
  const first = capturePose(player, 640, 480),
    second = structuredClone(first)
  first.root = { x: -2, y: 3, scale: 0.0001, angle: 4 * Math.PI - 0.1, side: 1 }
  second.root = { x: 3, y: -2, scale: 2, angle: -4 * Math.PI + 0.1, side: -1 }
  first.markers[0] = { x: -7, y: 12 }
  second.markers[0] = { x: 16, y: -16 }
  first.motion[0] = { x: -3, y: 4 }
  second.motion[0] = { x: 3, y: -4 }
  first.secondary.bob = -2
  second.secondary.bob = 2
  const data = { version: 1, character: player.character, keyframes: [first, second] }
  const sequence = parseSequence(JSON.stringify(data))
  assert.deepEqual(sequence, data)
  for (const time of [0, 1, 250, 500, 999, 1000]) {
    const sample = sampleSequence(sequence, time, 4096, 2160)
    const numbers = [
      sample.frame.x,
      sample.frame.y,
      sample.frame.scale,
      sample.frame.angle,
      ...sample.frame.markers.flatMap((p) => [p.x, p.y]),
      ...sample.motion.flatMap((p) => [p.x, p.y]),
      ...Object.values(sample.secondary),
    ]
    assert.ok(numbers.every(Number.isFinite))
    assert.ok(sample.frame.scale > 0)
  }
  assert.ok(sampleSequence(sequence, 0, 4096, 2160).frame.markers[0].x < 0)
  assert.ok(sampleSequence(sequence, 1000, 4096, 2160).frame.markers[0].x > 4096)
})

test('local capture obeys the same pose limits and unusable dimensions fail explicitly', () => {
  assert.throws(
    () => capturePose({ ...player, frame: { ...player.frame, x: 1e308 } }, 640, 480),
    /outside the supported range/,
  )
  assert.throws(() => capturePose(player, Infinity, 480), /no usable size/)
  const sequence = createSequence(player.character)
  sequence.keyframes.push(capturePose(player, 640, 480))
  assert.throws(() => sampleSequence(sequence, 0, 1e308, 480), /no usable size/)
})

test('capture rejects missing poses and invalid transition durations', () => {
  assert.throws(() => capturePose({ ...player, frame: null }, 640, 480), /no pose/)
  assert.throws(() => capturePose(player, 640, 480, 100), /between 250/)
})

test('captured physics poses contain only authored scalar channels', () => {
  const dynamics = { ...player.dynamics, carry: 0.01, points: [{ x: 0, vx: 4 }], last: 100 }
  const sequence = createSequence(player.character)
  sequence.keyframes.push(capturePose({ ...player, dynamics }, 640, 480))
  const restored = parseSequence(JSON.stringify(sequence))
  assert.deepEqual(restored, JSON.parse(JSON.stringify(sequence)))
  const output = sampleSequence(sequence, 0, 640, 480)
  assert.deepEqual(output.secondary, player.dynamics)
  Object.assign(dynamics, output.secondary)
  assert.equal(dynamics.last, 100)
  assert.equal(dynamics.points[0].vx, 4)
})

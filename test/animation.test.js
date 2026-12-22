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

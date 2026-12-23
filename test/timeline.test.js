import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Timeline } from '../src/timeline.js'
import { maximumKeyframes, parseSequence, sequenceDuration } from '../src/animation.js'

const width = 640
const height = 480
function performer(x = 320) {
  return {
    character: 'Street Star',
    frame: {
      x,
      y: 240,
      scale: 48,
      angle: 0,
      side: 1,
      markers: Array.from({ length: 5 }, (_, i) => ({ x: x + i * 10, y: 80 })),
    },
    motion: Array.from({ length: 5 }, (_, i) => ({ x: i / 10, y: -i / 10 })),
    dynamics: { sway: 0.1, bob: 0.2, wobble: 0.02, nod: 0.04 },
  }
}

function twoPoses() {
  const t = new Timeline('Street Star')
  t.capture(performer(160), width, height, 1000)
  t.capture(performer(480), width, height, 1500)
  return t
}

test('capture selects newest snapshot, sets transition from previous pose and samples authored pose', () => {
  const t = twoPoses()
  assert.equal(t.selectedIndex, 1)
  assert.equal(t.playheadMs, 1500)
  assert.equal(t.sequence.keyframes[0].durationMs, 1500)
  assert.equal(t.active, false)
  t.seek(750)
  t.capture(performer(600), width, height, 750)
  assert.equal(t.sequence.keyframes[2].root.x, 0.5)
  assert.equal(t.playheadMs, 2250)
  assert.equal(t.active, false)
})

test('playback pause and resume use explicit time; ends at final pose and restarts', () => {
  const t = twoPoses()
  t.togglePlayback(100)
  t.advance(400)
  assert.equal(t.playheadMs, 300)
  t.togglePlayback(600)
  assert.equal(t.playheadMs, 500)
  assert.equal(t.playing, false)
  t.advance(5000)
  assert.equal(t.playheadMs, 500)
  t.togglePlayback(5000)
  t.advance(6000)
  assert.equal(t.playheadMs, 1500)
  assert.equal(t.active, true)
  assert.equal(t.playing, false)
  t.togglePlayback(7000)
  assert.equal(t.playheadMs, 0)
  t.advance(7250)
  assert.equal(t.playheadMs, 250)
  t.live()
  assert.equal(t.playing, false)
  assert.equal(t.active, false)
})

test('duration updates preserve selected preview, clamp playhead and remain undoable', () => {
  const t = twoPoses()
  t.select(0)
  t.seek(1200)
  t.setDuration(500)
  assert.equal(t.active, true)
  assert.equal(t.playheadMs, 500)
  assert.equal(sequenceDuration(t.sequence), 500)
  assert.equal(t.undo(), true)
  assert.equal(sequenceDuration(t.sequence), 1500)
  assert.equal(t.active, false)
  assert.equal(t.redo(), true)
  assert.equal(sequenceDuration(t.sequence), 500)
  assert.throws(() => t.setDuration(249), /Transition length/)
  assert.equal(sequenceDuration(t.sequence), 500)
})

test('delete, clear and branching history retain independent snapshots', () => {
  const t = twoPoses()
  assert.equal(t.deleteSelected(), true)
  assert.equal(t.sequence.keyframes.length, 1)
  t.clear()
  assert.equal(t.sequence.keyframes.length, 0)
  assert.equal(t.deleteSelected(), false)
  assert.equal(t.undo(), true)
  assert.equal(t.sequence.keyframes.length, 1)
  t.capture(performer(320), width, height, 1000)
  assert.equal(t.canRedo, false)
  assert.equal(t.redo(), false)
  assert.equal(t.sequence.keyframes[1].root.x, 0.5)
})

test('history retains at most forty entries, and loaded sequences reset history without aliasing', () => {
  const t = twoPoses()
  for (let i = 0; i < 45; i++) t.setDuration(1000 + i)
  let count = 0
  while (t.undo()) count++
  assert.equal(count, 39)
  const imported = parseSequence(JSON.stringify(twoPoses().sequence))
  t.load(imported)
  assert.equal(t.selectedIndex, 0)
  assert.equal(t.defaultDurationMs, 1500)
  assert.equal(t.canUndo, false)
  assert.equal(t.canRedo, false)
  imported.keyframes[0].root.x = 0.99
  assert.equal(t.sequence.keyframes[0].root.x, 0.25)
})

test('pose limit and invalid duration do not mutate the timeline; performers stay independent', () => {
  const t = new Timeline('Street Star')
  const other = new Timeline('Folk Dancer')
  const p = performer()
  assert.throws(() => t.capture(p, width, height, 0), /Transition length/)
  assert.equal(t.sequence.keyframes.length, 0)
  for (let i = 0; i < maximumKeyframes; i++) t.capture(p, width, height, 1000)
  assert.throws(() => t.capture(p, width, height, 1000), /at most 200/)
  assert.equal(t.sequence.keyframes.length, maximumKeyframes)
  assert.equal(other.sequence.keyframes.length, 0)
  assert.equal(other.sequence.character, 'Folk Dancer')
})

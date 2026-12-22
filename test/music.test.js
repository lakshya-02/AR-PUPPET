import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Guitar, pluck, AudioEngine } from '../src/music.js'
const neutral = Array.from({ length: 5 }, (_, i) => ({ x: i * 0.6, y: 1 }))
function bend(i, by) {
  const input = neutral.slice()
  input[i] = { ...input[i], y: 1 - by }
  return input
}
test('strums use speed, cooldown, hysteresis and chord assistance', () => {
  const g = new Guitar()
  assert.equal(g.read(neutral, neutral, 0), undefined)
  const first = g.read(bend(1, 0.32), neutral, 120)
  assert.equal(first.pitches.length, 5)
  assert.ok(first.velocity < 1)
  g.read(bend(1, 0.2), neutral, 135)
  assert.equal(g.read(bend(1, 0.4), neutral, 150), undefined)
  g.read(neutral, neutral, 160)
  assert.equal(g.read(bend(1, 0.5), neutral, 195), undefined)
  assert.equal(g.read(bend(1, 0.5), neutral, 365), undefined)
  g.read(neutral, neutral, 400)
  const second = g.read(bend(1, 0.52), neutral, 425)
  assert.ok(second.velocity > first.velocity)
  assert.equal(g.hits, 2)
  assert.equal(g.chord, 'G')
  g.resetInput()
  assert.equal(g.read(bend(1, 0.7), neutral, 640), undefined)
})
test('a moderate unhurried index curl can strum at default sensitivity', () => {
  const g = new Guitar()
  g.read(neutral, neutral, 0)
  g.read(bend(1, 0.12), neutral, 200)
  const event = g.read(bend(1, 0.24), neutral, 400)
  assert.ok(event, 'the index curl should trigger a strum')
  assert.equal(event.pitches.length, 5)
})
test('single notes, pinch selection and no repeats on hold', () => {
  const g = new Guitar()
  g.read(neutral, neutral, 0)
  const pinch = [neutral[1], ...neutral.slice(1)]
  g.read(pinch, neutral, 35)
  g.read(pinch, neutral, 105)
  assert.equal(g.chord, 'G')
  assert.equal(g.hits, 0)
  assert.equal(g.read(bend(3, 0.5), neutral, 140).pitches.length, 1)
  assert.equal(g.read(bend(3, 0.6), neutral, 310), undefined)
})
test('synthesis produces a bounded, decaying waveform and cleanup closes audio once', () => {
  const samples = new Float32Array(48000)
  pluck(samples, 48000, 57)
  assert.ok(samples.some((v) => Math.abs(v) > 0.1))
  assert.ok(samples.every((v) => Math.abs(v) <= 1))
  assert.ok(samples.slice(-1000).every((v) => Math.abs(v) < 0.001))
  const engine = new AudioEngine()
  let closed = 0
  engine.ctx = {
    async close() {
      closed++
    },
  }
  engine.stop()
  engine.stop()
  assert.equal(closed, 1)
})

test('distinct guitar fingers can play within one cooldown and simultaneous picks are preserved', () => {
  const g = new Guitar()
  g.read(neutral, neutral, 0)
  assert.equal(g.read(bend(1, 0.5), neutral, 40).pitches.length, 5)
  const indexAndMiddle = bend(1, 0.5)
  indexAndMiddle[2] = { ...neutral[2], y: 0.5 }
  assert.equal(g.read(indexAndMiddle, neutral, 100).pitches.length, 1)
  assert.equal(g.read(indexAndMiddle, neutral, 180), undefined)
  g.read(neutral, neutral, 220)
  const simultaneous = bend(2, 0.5)
  simultaneous[3] = { ...neutral[3], y: 0.5 }
  const twoNotes = g.read(simultaneous, neutral, 260)
  assert.equal(twoNotes.pitches.length, 2)
  assert.equal(g.hits, 4)
})

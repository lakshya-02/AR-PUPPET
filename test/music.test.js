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

test('recording destination tracks still stop when audio disconnect throws', () => {
  const engine = new AudioEngine()
  let ended = 0
  engine.ctx = {
    state: 'running',
    createMediaStreamDestination: () => ({ stream: { getTracks: () => [{ stop: () => ended++ }] } }),
  }
  engine.output = {
    connect() {},
    disconnect() {
      throw new Error('Context closed during disconnect')
    },
  }
  const recording = engine.recording()
  assert.throws(() => recording.release(), /Context closed/)
  recording.release()
  assert.equal(ended, 1)
})

test('easy play responds to sideways and upward excursions without firing on jitter or held fingers', () => {
  const g = new Guitar()
  const move = (i, x, y) => neutral.map((p, j) => (j === i ? { x: p.x + x, y: p.y + y } : p))
  g.read(neutral, neutral, 0)
  for (let time = 20; time <= 200; time += 20)
    assert.equal(g.read(move(2, 0.02 * Math.sin(time), 0.035), neutral, time), undefined)
  const pick = g.read(move(2, 0.24, 0), neutral, 230)
  assert.equal(pick.pitches.length, 1)
  for (let time = 250; time <= 500; time += 25)
    assert.equal(g.read(move(2, 0.24, 0), neutral, time), undefined)
  g.read(neutral, neutral, 525)
  assert.equal(g.read(move(2, 0, 0.24), neutral, 550).pitches.length, 1)
  g.read(neutral, neutral, 575)
  assert.equal(g.read(move(1, -0.24, 0.02), neutral, 600).pitches.length, 5)
})

test('manual play retains downward strums and chord progression survives intervening picks', () => {
  const manual = new Guitar()
  manual.assisted = false
  manual.read(neutral, neutral, 0)
  const sideways = neutral.map((p, i) => (i === 1 ? { ...p, x: p.x + 0.5 } : p))
  assert.equal(manual.read(sideways, neutral, 100), undefined)
  assert.equal(manual.read(bend(1, 0.5), neutral, 150).pitches.length, 5)
  assert.equal(manual.chord, 'C')
  const easy = new Guitar()
  easy.strike(0, 0.7, 100)
  easy.strike(2, 0.7, 200)
  assert.equal(easy.strike(0, 0.7, 350).pitches.length, 6)
  assert.equal(easy.chord, 'G')
})

test('warmer string excitation starts at zero and retains a bounded decaying waveform', () => {
  const samples = new Float32Array(48000)
  let seed = 42
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
  pluck(samples, 48000, 57, random)
  assert.equal(Math.abs(samples[0]), 0)
  assert.ok(samples.some((v) => Math.abs(v) > 0.1))
  assert.ok(samples.every((v) => Number.isFinite(v) && Math.abs(v) <= 1))
  assert.ok(samples.slice(-1000).every((v) => Math.abs(v) < 0.001))
})

test('easy play does not mistake a naturally close thumb for a pinch or mute unrelated fingers', () => {
  const g = new Guitar()
  const close = neutral.map((p, i) => (i === 0 ? { x: neutral[1].x - 0.25, y: 1 } : p))
  g.read(close, close, 0)
  const move = close.map((p, i) => (i === 3 ? { ...p, x: p.x + 0.3 } : p))
  assert.equal(g.read(move, close, 100).pitches.length, 1)
  const pinch = close.map((p, i) => (i === 0 ? close[1] : p))
  g.read(pinch, close, 200)
  assert.equal(g.chord, 'G')
  const middle = pinch.map((p, i) => (i === 2 ? { ...p, y: p.y - 0.3 } : p))
  assert.equal(g.read(middle, close, 250).pitches.length, 1)
})

test('reacquiring a held finger at high sensitivity requires re-arming before any note', () => {
  const g = new Guitar()
  g.sensitivity = 2
  g.read(neutral, neutral, 0)
  const held = bend(2, 0.14)
  g.read(held, neutral, 300)
  assert.equal(g.read(held, neutral, 333), undefined)
  assert.equal(g.hits, 0)
  g.read(neutral, neutral, 350)
  assert.equal(g.read(held, neutral, 383).pitches.length, 1)
})

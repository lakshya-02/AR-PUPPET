import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Guitar, pluck, AudioEngine } from '../src/music.js'
import { folkEvents, folkGain, synthFolk } from '../src/folk.js'
const neutral = Array.from({ length: 5 }, (_, i) => ({ x: i * 0.6, y: 1 }))
function bend(i, by) {
  const input = neutral.slice()
  input[i] = { ...input[i], y: 1 - by }
  return input
}
test('manual strums use speed, cooldown and hysteresis', () => {
  const g = new Guitar()
  g.assisted = false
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
  assert.equal(g.chord, 'C')
  g.resetInput()
  assert.equal(g.read(bend(1, 0.7), neutral, 640), undefined)
})
test('a moderate unhurried index curl can strum at default manual sensitivity', () => {
  const g = new Guitar()
  g.assisted = false
  g.read(neutral, neutral, 0)
  g.read(bend(1, 0.12), neutral, 200)
  const event = g.read(bend(1, 0.24), neutral, 400)
  assert.ok(event, 'the index curl should trigger a strum')
  assert.equal(event.pitches.length, 5)
})
test('manual single notes, pinch selection and no repeats on hold', () => {
  const g = new Guitar()
  g.assisted = false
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

test('manual guitar fingers can play within one cooldown and simultaneous picks are preserved', () => {
  const g = new Guitar()
  g.assisted = false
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

test('easy melody accepts every finger and both directions, accumulating small deliberate movement', () => {
  const g = new Guitar()
  let time = 0
  let pose = neutral.map((p) => ({ ...p }))
  g.read(pose, neutral, time)
  const heard = []
  for (let step = 0; step < 16; step++) {
    const i = step % 5,
      axis = step % 2 ? 'x' : 'y',
      sign = step % 4 < 2 ? 1 : -1
    for (let chunk = 0; chunk < 3; chunk++) {
      pose = pose.map((p, j) => (j === i ? { ...p, [axis]: p[axis] + sign * 0.04 } : p))
      const note = g.read(pose, neutral, (time += 60))
      if (note) heard.push(note)
    }
  }
  assert.deepEqual(
    heard.map((n) => n.pitches[0]),
    [60, 64, 67, 69, 67, 71, 74, 71, 69, 72, 76, 72, 69, 65, 62, 60],
  )
  assert.ok(heard.every((n) => n.pitches.length === 1 && n.velocity >= 0.44 && n.velocity <= 0.78))
  assert.deepEqual(
    heard.filter((n) => n.bass !== undefined).map((n) => n.bass),
    [48, 43, 45, 41],
  )
  assert.ok(heard[0].duration > heard[1].duration)
  assert.equal(heard.at(-1).duration, 0.95)
  assert.equal(g.chord, 'F')
})

test('easy melody ignores jitter, simultaneous duplicates, held positions and idle gaps', () => {
  const g = new Guitar()
  const move = (i, x, y) => neutral.map((p, j) => (j === i ? { x: p.x + x, y: p.y + y } : p))
  g.read(neutral, neutral, 0)
  for (let t = 20; t <= 200; t += 20)
    assert.equal(g.read(move(2, 0.02 * Math.sin(t), 0.035), neutral, t), undefined)
  const first = g.read(move(0, 0.16, 0), neutral, 220)
  assert.deepEqual(first.pitches, [60])
  const all = neutral.map((p) => ({ x: p.x + 0.25, y: p.y - 0.2 }))
  assert.equal(g.read(all, neutral, 240), undefined, 'global cooldown discards duplicate movements')
  for (let t = 260; t <= 600; t += 20) assert.equal(g.read(all, neutral, t), undefined)
  const reversal = g.read(neutral, neutral, 620)
  assert.deepEqual(reversal.pitches, [64])
  assert.equal(
    g.read(all, neutral, 1300),
    undefined,
    'reacquire primes current pose rather than emitting',
  )
  assert.equal(g.read(all, neutral, 1350), undefined)
  g.resetInput()
  assert.equal(g.read(neutral, neutral, 1380), undefined)
  assert.equal(g.hits, 2)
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

test('easy melody responds to meaningful palm roll and pitch, not angle wrap or static holds', () => {
  const g = new Guitar()
  g.read(neutral, neutral, 0, { angle: Math.PI - 0.02, pitch: 0 })
  assert.equal(g.read(neutral, neutral, 150, { angle: -Math.PI + 0.02, pitch: 0 }), undefined)
  assert.deepEqual(g.read(neutral, neutral, 300, { angle: -Math.PI + 0.28, pitch: 0 }).pitches, [60])
  assert.equal(g.read(neutral, neutral, 450, { angle: -Math.PI + 0.28, pitch: 0 }), undefined)
  assert.deepEqual(g.read(neutral, neutral, 600, { angle: -Math.PI + 0.28, pitch: 0.24 }).pitches, [64])
  assert.equal(g.read(neutral, neutral, 750, { angle: -Math.PI + 0.28, pitch: 0.24 }), undefined)
})

test('reacquiring a held finger at high sensitivity requires fresh motion before any note', () => {
  const g = new Guitar()
  g.sensitivity = 2
  g.read(neutral, neutral, 0)
  const held = bend(2, 0.14)
  g.read(held, neutral, 500)
  assert.equal(g.read(held, neutral, 533), undefined)
  assert.equal(g.hits, 0)
  assert.equal(g.read(neutral, neutral, 550).pitches.length, 1)
})

test('first note during explicit audio resume plays once, and stopping cancels pending notes', async () => {
  const engine = new AudioEngine()
  let resolveResume,
    played = 0
  const ctx = {
    state: 'suspended',
    currentTime: 0,
    sampleRate: 8000,
    resume() {
      return new Promise((resolve) => {
        resolveResume = () => {
          this.state = 'running'
          resolve()
        }
      })
    },
    async close() {
      this.state = 'closed'
    },
    createGain() {
      return { gain: {}, connect() {} }
    },
    createBuffer(_channels, size) {
      const data = new Float32Array(size)
      return { getChannelData: () => data }
    },
    createBufferSource() {
      return {
        connect() {},
        start() {
          played++
        },
      }
    },
  }
  engine.ctx = ctx
  engine.output = {}
  const note = { pitches: [60], velocity: 0.6 }
  assert.equal(engine.play(note), false, 'no implicit resume without explicit interaction')
  const enabling = engine.enable()
  assert.equal(engine.play(note), true)
  assert.equal(played, 0)
  resolveResume()
  assert.equal(await enabling, true)
  assert.equal(played, 1)
  ctx.state = 'suspended'
  const again = engine.enable()
  engine.play(note)
  engine.stop()
  resolveResume()
  assert.equal(await again, false)
  assert.equal(played, 1)
})

test('automatic Duo backing needs an unlocked context, remains phase-aligned, and stops without cutting other notes', (t) => {
  const engine = new AudioEngine()
  t.after(() => engine.stop())
  const scheduled = []
  let disconnected = 0
  const bus = {
    connect() {},
    disconnect() {
      disconnected++
    },
  }
  const ctx = {
    state: 'suspended',
    currentTime: 10,
    createGain: () => bus,
    async close() {
      this.state = 'closed'
    },
  }
  engine.ctx = ctx
  engine.output = {}
  engine.play = () => {
    throw new Error('Duo auto backing must not use guitar samples')
  }
  engine.playFolk = (event, at) => scheduled.push({ event, at, destination: engine.backingBus })
  engine.autoBacking(true)
  assert.equal(engine.backingBeatMs(), null)
  assert.equal(scheduled.length, 0, 'must not unlock the audio context automatically')
  ctx.state = 'running'
  engine.autoBacking(false)
  assert.equal(scheduled.length, 0, 'no backing while tracking is ineligible')
  engine.autoBacking(true)
  const timer = engine.timer
  assert.deepEqual(
    scheduled.map((n) => n.event.kind),
    ['low', 'high', 'bell', 'reed'],
  )
  assert.ok(scheduled.every((n) => n.at === 10 && n.destination === bus))
  engine.autoBacking(true)
  assert.equal(engine.timer, timer, 'repeated tracking updates must not restart the beat')
  assert.equal(scheduled.length, 4)
  ctx.currentTime = 10.4
  engine.tickBacking()
  assert.equal(scheduled.at(-1).at, 10.4)
  assert.equal(scheduled.at(-1).event.kind, 'high')
  ctx.currentTime = 11.8
  engine.tickBacking()
  assert.equal(Math.round(engine.backingBeatMs()), 1800)
  assert.deepEqual(
    scheduled.slice(5).map((n) => n.event.kind),
    ['high', 'reed'],
  )
  assert.ok(
    scheduled.slice(5).every((n) => Math.abs(n.at - 11.8) < 1e-6),
    'skip missed notes instead of bursting',
  )
  engine.autoBacking(false)
  assert.equal(engine.backingBeatMs(), null)
  assert.equal(engine.timer, null)
  assert.equal(disconnected, 1)
  engine.autoBacking(false)
  assert.equal(disconnected, 1)
  assert.equal(ctx.state, 'running', 'other instrument sound is not closed')
})

test('explicit manual backing survives automatic tracking loss and stops on its own toggle', (t) => {
  const engine = new AudioEngine()
  t.after(() => engine.stop())
  engine.ctx = {
    state: 'running',
    currentTime: 0,
    createGain: () => ({ connect() {}, disconnect() {} }),
    async close() {},
  }
  engine.output = {}
  engine.play = () => true
  engine.backing(true)
  const timer = engine.timer
  engine.autoBacking(true)
  engine.autoBacking(false)
  assert.equal(engine.timer, timer)
  assert.equal(engine.backingBeatMs(), 0)
  engine.backing(false)
  assert.equal(engine.timer, null)
  assert.equal(engine.backingBeatMs(), null)
})

test('guided phrase accents bass gently and releases notes at their authored musical duration', () => {
  const engine = new AudioEngine()
  const gains = [],
    starts = [],
    envelopes = []
  engine.output = {}
  engine.ctx = {
    state: 'running',
    currentTime: 3,
    sampleRate: 8000,
    createGain() {
      const node = {
        gain: {
          value: 0,
          setTargetAtTime(...a) {
            envelopes.push(a)
          },
        },
        connect() {},
      }
      gains.push(node)
      return node
    },
    createBuffer(_channels, size) {
      const data = new Float32Array(size)
      return { getChannelData: () => data }
    },
    createBufferSource() {
      return {
        connect() {},
        start(when) {
          starts.push(when)
        },
      }
    },
  }
  assert.equal(engine.play({ pitches: [60], bass: 48, velocity: 0.6, duration: 0.68 }, 3), true)
  assert.deepEqual(starts, [3, 3], 'bass accent shares the melodic onset')
  assert.equal(gains[1].gain.value, 0.36)
  assert.equal(envelopes.length, 1)
  assert.equal(envelopes[0][0], 0)
  assert.ok(Math.abs(envelopes[0][1] - (3 + 0.68 * 0.65)) < 1e-6)
  assert.ok(gains[0].gain.value < 0.3)
})

test('original folk eight-beat phrase has distinct drum-led accents and bounded synthesized audio', () => {
  const events = Array.from({ length: 24 }, (_, i) => folkEvents(i))
  assert.deepEqual(folkEvents(24), events[0])
  for (const index of [0, 12]) {
    assert.deepEqual(
      events[index].slice(0, 3).map((e) => e.kind),
      ['low', 'high', 'bell'],
    )
    assert.equal(events[index][0].velocity, 0.82)
  }
  const reedNotes = events
    .flat()
    .filter((e) => e.kind === 'reed')
    .map((e) => e.midi)
  assert.deepEqual(reedNotes, [62, 66, 64, 69, 71, 69, 66, 64, 66, 62, 57, 62])
  const kinds = new Set(events.flat().map((e) => e.kind))
  assert.deepEqual([...kinds].sort(), ['bell', 'high', 'low', 'reed'])
  let seed = 4
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
  const rate = 24000,
    mix = new Float32Array(rate * 5)
  for (let i = 0; i < 24; i++)
    for (const event of events[i]) {
      const samples = synthFolk(event, rate, random)
      assert.ok(samples.every((v) => Number.isFinite(v) && Math.abs(v) <= 1))
      assert.ok(samples.some((v) => Math.abs(v) > 0.1))
      assert.equal(Math.abs(samples[0]), 0)
      assert.ok(Math.abs(samples.at(-1)) < 0.005)
      for (let j = 0; j < samples.length; j++) mix[i * 4800 + j] += samples[j] * folkGain(event)
    }
  assert.ok(
    mix.every((v) => Math.abs(v) < 0.85),
    'mixed phrase has headroom',
  )
})

test('automatic folk backing rejoins existing dancer phase after silent time', (t) => {
  const engine = new AudioEngine()
  t.after(() => engine.stop())
  const played = []
  engine.ctx = {
    state: 'running',
    currentTime: 10,
    createGain: () => ({ connect() {}, disconnect() {} }),
    async close() {},
  }
  engine.output = {}
  engine.playFolk = (event, when) => played.push({ event, when })
  engine.autoBacking(true, 2400)
  assert.equal(Math.round(engine.backingBeatMs()), 2400)
  assert.deepEqual(
    played.map((n) => n.event.kind),
    ['low', 'high', 'bell', 'reed'],
  )
  assert.equal(played.at(-1).event.midi, 66, 'joins second half of phrase, not first')
  engine.autoBacking(false)
  const prior = played.length
  assert.equal(engine.backingBeatMs(), null)
  engine.ctx.currentTime = 13
  engine.autoBacking(true, 5400)
  assert.equal(Math.round(engine.backingBeatMs()), 5400)
  assert.equal(played[prior].event.kind, 'low')
  assert.equal(played.at(-1).event.midi, 66, 'resumes next aligned subdivision in the new phrase')
  assert.ok(played.slice(prior).every((n) => Math.abs(n.when - 13) < 1e-6))
})

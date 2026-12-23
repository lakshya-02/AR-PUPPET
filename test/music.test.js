import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Guitar, pluck, AudioEngine } from '../src/music.js'
import { measure, Tracker } from '../src/tracking.js'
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

test('easy melody accepts every finger and both directions, accumulating deliberate movement', () => {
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
  assert.equal(heard.length, 16)
  assert.deepEqual(
    heard.map((n) => n.fingers[0]),
    Array.from({ length: 16 }, (_, i) => i % 5),
  )
  assert.deepEqual(
    heard.map((n) => n.pitches[0]),
    [48, 55, 60, 69, 74, 50, 55, 62, 67, 76, 45, 64, 60, 67, 72, 48],
  )
  assert.ok(heard.every((n) => n.velocity >= 0.52 && n.velocity <= 0.82))
  assert.ok(heard.filter((n) => n.fingers[0] === 1).every((n) => n.pitches.length === 3))
  assert.ok(heard.filter((n) => n.fingers[0] !== 1).every((n) => n.pitches.length === 1))
  assert.deepEqual(
    heard.filter((n) => n.bass !== undefined).map((n) => n.bass),
    [43, 45, 41],
  )
  assert.ok(heard[0].duration > heard[1].duration)
  assert.equal(g.chord, 'F')
})

test('easy melody ignores jitter, simultaneous duplicates, held positions and idle gaps', () => {
  const g = new Guitar()
  const move = (i, x, y) => neutral.map((p, j) => (j === i ? { x: p.x + x, y: p.y + y } : p))
  g.read(neutral, neutral, 0)
  for (let t = 20; t <= 200; t += 20)
    assert.equal(g.read(move(2, 0.02 * Math.sin(t), 0.035), neutral, t), undefined)
  const first = g.read(move(0, 0.16, 0), neutral, 220)
  assert.deepEqual(first.pitches, [48])
  const all = neutral.map((p) => ({ x: p.x + 0.25, y: p.y - 0.2 }))
  assert.equal(g.read(all, neutral, 240), undefined, 'global cooldown discards duplicate movements')
  for (let t = 260; t <= 600; t += 20) assert.equal(g.read(all, neutral, t), undefined)
  const reversal = g.read(neutral, neutral, 620)
  assert.equal(reversal.fingers.length, 2)
  assert.ok(reversal.pitches.length <= 4)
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

test('all five fingers have distinct audible roles and alternating picks need not wait for the same finger', () => {
  const roles = []
  for (let i = 0; i < 5; i++) {
    const g = new Guitar()
    g.read(neutral, neutral, 0)
    const n = g.read(bend(i, 0.14), neutral, 100)
    assert.deepEqual(n.fingers, [i])
    roles.push(n)
  }
  assert.deepEqual(
    roles.map((n) => n.pitches),
    [[48], [55, 60, 64], [60], [67], [72]],
  )
  assert.equal(new Set(roles.map((n) => n.duration)).size, 5)
  const g = new Guitar()
  g.read(neutral, neutral, 0)
  const first = bend(0, 0.16)
  assert.deepEqual(g.read(first, neutral, 100).fingers, [0])
  const second = first.map((p, i) => (i === 4 ? { ...p, x: p.x + 0.16 } : p))
  assert.equal(g.read(second, neutral, 190), undefined)
  assert.deepEqual(g.read(second, neutral, 266).fingers, [4])
  assert.equal(g.read(second, neutral, 300), undefined)
  const all = second.map((p, i) => ({ ...p, x: p.x + (0.15 + i * 0.05) }))
  const n = g.read(all, neutral, 440)
  assert.deepEqual(n.fingers, [4, 3])
  assert.equal(n.pitches.length, 2)
  assert.equal(g.read(all, neutral, 600), undefined, 'suppressed fingers never sound on a held pose')
})

test('guided guitar spaces dense gestures and collects distinct picks without repeating a hold', () => {
  const guitar = new Guitar()
  const pose = neutral.map((p) => ({ ...p }))
  guitar.read(pose, neutral, 0)
  const move = (finger, now) => {
    pose[finger].x += 0.15
    return guitar.read(pose, neutral, now)
  }
  assert.deepEqual(move(0, 20).fingers, [0], 'first deliberate movement is immediate')
  assert.equal(move(4, 74), undefined)
  assert.equal(move(2, 126), undefined)
  const picked = guitar.read(pose, neutral, 185)
  assert.deepEqual(picked.fingers.slice().sort(), [2, 4], 'two quick different fingers both sound')
  for (let t = 205; t <= 405; t += 20) assert.equal(guitar.read(pose, neutral, t), undefined)
  const onsets = [],
    roles = new Set()
  for (let t = 425; t <= 3425; t += 25) {
    const note = move(((t - 425) / 25) % 5, t)
    if (note) {
      onsets.push(t)
      for (const finger of note.fingers) roles.add(finger)
    }
  }
  assert.equal(roles.size, 5, 'dense input still lets all five roles sound')
  assert.ok(onsets.length >= 16 && onsets.length <= 18)
  assert.ok(onsets.every((t, i) => i === 0 || t - onsets[i - 1] >= 165))
  assert.equal(move(4, 3450), undefined)
  guitar.resetInput()
  assert.equal(guitar.read(pose, neutral, 3650), undefined, 'lost tracking does not leak a queued note')
  assert.equal(guitar.read(pose, neutral, 3750), undefined)
})

test('one tracked finger stroke cannot queue a late note from its smoothed tail', () => {
  const points = Array.from({ length: 21 }, () => [0, 0])
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 31
    points[5 + i * 4] = [x, 92]
    points[6 + i * 4] = [x, 126]
    points[8 + i * 4] = [x * 1.45, 185 - Math.abs(x) * 0.38]
  }
  points[4] = [-103, 73]
  const landmark = (middle = 0) =>
    measure(
      points.map(([x, y], index) => ({
        x: (320 + x) / 640 + (index === 12 ? middle : 0),
        y: 1 - (210 + y) / 480,
        z: 0,
      })),
      640,
      480,
    )
  for (const ms of [16, 33, 80, 180]) {
    const track = new Tracker(),
      guitar = new Guitar(),
      heard = []
    let now = 0
    const feed = (count, middle) => {
      for (let i = 0; i < count; i++) {
        now += ms
        track.update(landmark(middle), now, 0.35)
        if (!track.neutral) continue
        const event = guitar.read(track.pose.local, track.neutral, now, track.pose)
        if (event) heard.push(event.fingers)
      }
    }
    feed(12, 0)
    assert.ok(track.neutral)
    feed(12, 0.18)
    assert.deepEqual(heard, [[2]], `initial stroke at ${ms}ms intervals`)
    feed(20, 0.18)
    assert.deepEqual(heard, [[2]], `held stroke must not produce another note at ${ms}ms`)
    feed(16, 0)
    assert.deepEqual(heard, [[2], [2]], `intentional reversal remains playable at ${ms}ms`)
  }
})

test('guided medium sensitivity stays quiet for tiny coherent moves and plays a moderate pick immediately', () => {
  const points = Array.from({ length: 21 }, () => [0, 0])
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 31
    points[5 + i * 4] = [x, 92]
    points[6 + i * 4] = [x, 126]
    points[8 + i * 4] = [x * 1.45, 185 - Math.abs(x) * 0.38]
  }
  points[4] = [-103, 73]
  const landmarks = (finger, offset) =>
    measure(
      points.map(([x, y], index) => ({
        x: (360 + x + (index === 4 + finger * 4 ? offset : 0)) / 720,
        y: 1 - (430 + y) / 960,
        z: 0,
      })),
      720,
      960,
    )
  for (let finger = 0; finger < 5; finger++) {
    const guitar = new Guitar()
    const rest = landmarks(finger, 0).local
    assert.equal(guitar.read(rest, rest, 0), undefined)
    for (let step = 1; step <= 6; step++) {
      const small = landmarks(finger, step * 1.4)
      assert.equal(guitar.read(small.local, rest, step * 32, small), undefined)
    }
    const intentional = landmarks(finger, 14)
    const event = guitar.read(intentional.local, rest, 224, intentional)
    assert.deepEqual(event.fingers, [finger])
    assert.equal(guitar.lastHit, 224)
    for (let time = 244; time <= 570; time += 20) {
      const held = landmarks(finger, 14 + Math.sin(time) * 0.8)
      assert.equal(guitar.read(held.local, rest, time, held), undefined)
    }
    assert.equal(guitar.hits, 1)
  }
})

test('a two-sample medium gesture still works with sparse phone updates and safely reprimes', () => {
  const g = new Guitar()
  g.read(neutral, neutral, 0)
  assert.equal(g.read(bend(3, 0.058), neutral, 180), undefined)
  const deliberate = g.read(bend(3, 0.12), neutral, 360)
  assert.deepEqual(deliberate.fingers, [3])
  for (let t = 540; t < 1200; t += 180) assert.equal(g.read(bend(3, 0.12), neutral, t), undefined)
  // A missing frame interval re-primes rather than replaying an unseen movement.
  assert.equal(g.read(neutral, neutral, 1800), undefined)
  assert.equal(g.read(bend(4, 0.058), neutral, 2000), undefined)
  assert.deepEqual(g.read(bend(4, 0.12), neutral, 2200).fingers, [4])
  g.resetInput()
  g.read(neutral, neutral, 2300)
  for (let t = 2400; t < 4000; t += 100)
    assert.equal(g.read(bend(2, Math.sin(t) * 0.07), neutral, t), undefined)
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

test('guided strings have objectively fuller sustain and safe bounded samples across registers', () => {
  const rate = 48000
  const rms = (samples, a, b) =>
    Math.sqrt(samples.slice(a, b).reduce((sum, v) => sum + v * v, 0) / (b - a))
  for (const midi of [48, 60, 67, 72, 77]) {
    const render = (guided) => {
      let seed = 42
      const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
      const samples = new Float32Array(rate * 1.8)
      pluck(samples, rate, midi, random, guided)
      assert.ok(samples.every((v) => Number.isFinite(v) && Math.abs(v) <= 1))
      assert.equal(Math.abs(samples[0]), 0)
      assert.ok(Math.abs(samples.at(-1)) < 0.001)
      return samples
    }
    const original = render(false),
      guided = render(true)
    assert.ok(
      rms(guided, 12000, 24000) > 2 * rms(original, 12000, 24000),
      'sustained body, MIDI ' + midi,
    )
  }
})

test('easy melody responds to meaningful palm roll and pitch, not angle wrap or static holds', () => {
  const g = new Guitar()
  g.read(neutral, neutral, 0, { angle: Math.PI - 0.02, pitch: 0 })
  assert.equal(g.read(neutral, neutral, 150, { angle: -Math.PI + 0.02, pitch: 0 }), undefined)
  assert.deepEqual(g.read(neutral, neutral, 300, { angle: -Math.PI + 0.28, pitch: 0 }).fingers, [1])
  assert.equal(g.read(neutral, neutral, 450, { angle: -Math.PI + 0.28, pitch: 0 }), undefined)
  assert.deepEqual(
    g.read(neutral, neutral, 600, { angle: -Math.PI + 0.28, pitch: 0.24 }).pitches,
    [55, 60, 64],
  )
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

test('automatic Duo delegates to recorded playback and preserves explicit manual backing separately', (t) => {
  const engine = new AudioEngine()
  t.after(() => engine.stop())
  const calls = []
  engine.ctx = {
    state: 'running',
    currentTime: 0,
    createGain: () => ({ connect() {}, disconnect() {} }),
    async close() {},
  }
  engine.output = {}
  engine.play = () => calls.push('manual')
  engine.recordedFolk = {
    update(ctx, dest, beat) {
      calls.push(['recorded', ctx === engine.ctx, dest === engine.output, beat])
    },
    stop() {
      calls.push('stop-recorded')
    },
    dispose() {
      calls.push('dispose-recorded')
    },
    beatMs() {
      return 2400
    },
  }
  engine.autoBacking(true, 2400)
  assert.deepEqual(calls, [['recorded', true, true, 2400]])
  assert.equal(engine.backingBeatMs(), 2400)
  assert.equal(engine.timer, undefined)
  engine.backing(true)
  assert.equal(calls.includes('manual'), false, 'automatic recording has priority')
  engine.autoBacking(false)
  assert.ok(calls.includes('stop-recorded'))
  assert.ok(calls.includes('manual'), 'explicit manual selection resumes separately')
  engine.backing(false)
  assert.equal(engine.timer, null)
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

test('guided guitar gain and compression are isolated from manual and recorded Duo output', () => {
  const engine = new AudioEngine()
  const gains = [],
    routes = [],
    starts = []
  const compressor = {
    threshold: {},
    knee: {},
    ratio: {},
    attack: {},
    release: {},
    connect(dest) {
      routes.push(['compressor', dest])
    },
  }
  engine.output = {}
  engine.ctx = {
    state: 'running',
    currentTime: 4,
    sampleRate: 8000,
    createDynamicsCompressor: () => compressor,
    createGain() {
      const node = {
        gain: { value: 0, setTargetAtTime() {} },
        connect(dest) {
          routes.push(['gain', dest])
        },
      }
      gains.push(node)
      return node
    },
    createBuffer(_channels, size) {
      const data = new Float32Array(size)
      return { getChannelData: () => data }
    },
    createBufferSource: () => ({
      connect() {},
      start(when) {
        starts.push(when)
      },
    }),
  }
  engine.play({ pitches: [55, 60, 64], velocity: 0.65 }, 4)
  engine.play({ pitches: [55, 60, 64], velocity: 0.65, guided: true }, 5)
  assert.ok(gains[1].gain.value > 2 * gains[0].gain.value)
  assert.deepEqual(routes, [
    ['gain', engine.output],
    ['compressor', engine.output],
    ['gain', compressor],
  ])
  assert.equal(compressor.threshold.value, -14)
  assert.equal(compressor.ratio.value, 5)
  assert.deepEqual(starts, [4, 4.014, 4.028, 5, 5.027, 5.054])
  assert.equal(engine.buffers.size, 6, 'manual buffers are unaffected by guided synthesis')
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

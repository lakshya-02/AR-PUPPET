import { clamp } from './tracking.js'
import { RecordedFolk } from './folk-track.js'

export const chords = {
  C: [48, 52, 55, 60, 64],
  G: [43, 47, 50, 55, 59, 67],
  Am: [45, 52, 57, 60, 64],
  F: [41, 48, 53, 57, 60, 65],
}
export const progression = Object.keys(chords)
// Five roles share a four-beat harmonic phrase, so arbitrary fingers still
// belong to the same key. Thumb is the bass, index brushes a chord, and the
// three remaining fingers pick increasingly high strings. Alternating chord
// tones add a melodic answer without requiring the player to learn chords.
const fingerPhrases = [
  [
    [48, 55],
    [55, 60, 64],
    [60, 64],
    [67, 69],
    [72, 76],
  ],
  [
    [43, 50],
    [55, 59, 62],
    [59, 62],
    [67, 71],
    [74, 76],
  ],
  [
    [45, 52],
    [57, 60, 64],
    [60, 64],
    [67, 69],
    [72, 76],
  ],
  [
    [41, 48],
    [53, 57, 60],
    [60, 65],
    [69, 67],
    [72, 77],
  ],
]
const holds = [1.0, 0.64, 0.68, 0.74, 0.86]
const accents = [0.12, 0, 0.075, 0.025]
const guidedNoteSpacing = 165
const guidedIntentLifetime = 200
const angleDistance = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
export function noteName(midi) {
  return (
    ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'][midi % 12] +
    (Math.floor(midi / 12) - 1)
  )
}
export class Guitar {
  chord = 'C'
  assisted = true
  sensitivity = 1.25
  lastHit = -Infinity
  lastStrike = []
  lastEvent = ''
  hits = 0
  next = false
  melodyStep = 0

  resetInput() {
    this.previous = null
    this.melodyInput = null
    this.latched = []
  }

  strike(string, velocity, now) {
    if (this.lastHit === -Infinity) this.lastStrike = []
    // Debounce each finger independently; a different finger is a new note.
    if (now - (this.lastStrike[string] ?? -Infinity) < 115) return
    this.lastStrike[string] = now
    if (string === 0 && this.next && this.assisted) this.rotate()
    const notes = chords[this.chord]
    const pitches = string ? [notes[notes.length - 4 + string]] : notes
    if (string === 0) this.next = true
    this.lastHit = now
    this.hits++
    this.lastEvent = string ? noteName(pitches[0]) : this.chord
    this.velocity = clamp(velocity, 0.18, 1)
    return { pitches, velocity: this.velocity }
  }

  rotate() {
    this.chord = progression[(progression.indexOf(this.chord) + 1) % progression.length]
    this.next = false
  }

  readMelody(local, now, orientation) {
    if (local?.length !== 5 || !local.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) {
      this.resetInput()
      return
    }
    const snapshot = () => local.map(({ x, y }) => ({ x, y }))
    const angles = ['angle', 'pitch'].map((key) =>
      Number.isFinite(orientation?.[key]) ? orientation[key] : null,
    )
    const input = this.melodyInput
    if (!input || now < input.time || now - input.time > 450) {
      this.melodyInput = {
        anchors: snapshot(),
        previous: snapshot(),
        angles,
        time: now,
        pending: new Map(),
        strokes: [],
      }
      return
    }
    input.time = now
    const threshold = 0.17 / this.sensitivity
    const moved = []
    for (let i = 0; i < local.length; i++) {
      const point = local[i],
        anchor = input.anchors[i]
      const dx = point.x - anchor.x,
        dy = point.y - anchor.y
      const distance = Math.hypot(dx, dy)
      const previous = input.previous[i]
      input.previous[i] = { x: point.x, y: point.y }
      const stroke = input.strokes[i]
      if (stroke) {
        // Tracking smooths a single physical pick over several frames. Treat
        // its monotonic tail as part of that pick, not another queued note.
        const quiet = Math.hypot(point.x - previous.x, point.y - previous.y) <= threshold * 0.08
        stroke.quiet = quiet ? stroke.quiet + 1 : 0
        if (stroke.quiet >= 2) {
          input.strokes[i] = null
          input.anchors[i] = input.previous[i]
          continue
        }
        if (dx * stroke.x + dy * stroke.y >= 0.76 * distance) {
          input.anchors[i] = input.previous[i]
          continue
        }
      }
      const px = previous.x - anchor.x,
        py = previous.y - anchor.y
      const priorDistance = Math.hypot(px, py)
      // A controlled medium excursion can arrive over two camera samples.
      // Tiny motion stays silent even if its first few samples agree.
      const coherent =
        priorDistance >= 0.055 / this.sensitivity &&
        distance >= 0.14 / this.sensitivity &&
        distance - priorDistance >= 0.024 / this.sensitivity &&
        dx * px + dy * py > 0.8 * distance * priorDistance
      if (distance >= threshold || coherent) {
        input.anchors[i] = input.previous[i]
        input.strokes[i] = { x: dx / distance, y: dy / distance, quiet: 0 }
        moved.push({ finger: i, travel: distance })
      }
    }
    let rotation = 0
    for (let i = 0; i < angles.length; i++) {
      if (angles[i] === null || input.angles[i] === null) {
        input.angles[i] = angles[i]
        continue
      }
      const delta = angleDistance(angles[i], input.angles[i])
      if (delta >= 0.24 / this.sensitivity) {
        input.angles[i] = angles[i]
        rotation = Math.max(rotation, delta * 0.5)
      }
    }
    // Whole-hand turns are a gentle chord accent only if no individual
    // finger moved. Play the first pick immediately, then allow a short
    // collection window so two fast picks can land together instead of
    // advancing the chord on every camera sample.
    if (!moved.length && rotation) moved.push({ finger: 1, travel: rotation })
    const cooling = now - this.lastHit < guidedNoteSpacing
    // A broad change just after a strike is usually the same hand action,
    // not five new notes. Rebase it above without queueing an echo.
    if (!cooling || moved.length <= 2) {
      for (const hit of moved) {
        const queuedAt = input.pending.get(hit.finger)?.queuedAt ?? now
        input.pending.set(hit.finger, { ...hit, at: now, queuedAt })
      }
    }
    if (cooling) return
    const selected = [...input.pending.values()]
      .filter(({ at }) => now - at <= guidedIntentLifetime)
      // Oldest distinct picks first, strongest first when simultaneous.
      // Equal-size rapid gestures should not starve the higher fingers.
      .sort((a, b) => a.queuedAt - b.queuedAt || b.travel - a.travel || a.finger - b.finger)
      .slice(0, 2)
    input.pending.clear()
    if (!selected.length) return
    const bar = Math.floor(this.melodyStep / 4) % fingerPhrases.length
    const beat = this.melodyStep % 4
    const phrase = fingerPhrases[bar]
    const pitches = []
    let travel = 0
    let duration = 0
    for (const { finger, travel: distance } of selected) {
      const notes = phrase[finger]
      pitches.push(
        ...(finger === 1 ? (beat === 3 ? [...notes].reverse() : notes) : [notes[beat % notes.length]]),
      )
      travel = Math.max(travel, distance)
      duration = Math.max(duration, holds[finger])
    }
    const fingers = selected.map(({ finger }) => finger)
    this.melodyStep = (this.melodyStep + 1) % (fingerPhrases.length * 4)
    this.chord = progression[bar]
    this.lastHit = now
    this.lastFingers = fingers
    this.lastEvent = fingers.includes(1) ? this.chord : noteName(pitches[0])
    this.velocity = clamp(0.52 + travel * 0.4 + accents[beat], 0.52, 0.82)
    this.hits++
    return {
      pitches: [...new Set(pitches)],
      fingers,
      guided: true,
      bass: beat === 0 && !fingers.includes(0) ? phrase[0][0] : undefined,
      duration,
      velocity: this.velocity,
    }
  }

  read(local, neutral, now, orientation) {
    if (this.assisted) return this.readMelody(local, now, orientation)
    // Manual mode retains deliberate downward curls and speed thresholds.
    const values = local.map((p, i) => neutral[i].y - p.y)
    const pinch = Math.hypot(local[0].x - local[1].x, local[0].y - local[1].y)
    const thresholdFor = (i) => (i === 1 ? 0.29 : 0.38) / this.sensitivity
    const prev = this.previous
    this.previous = { values, time: now }
    if (!prev || now - prev.time > 250) {
      this.latched = values.map((v, i) => v >= thresholdFor(i) * 0.42)
      this.latched[0] = pinch < 0.4
      return
    }
    if (pinch > 0.45) this.latched[0] = false
    if (pinch < 0.26 && !this.latched[0]) {
      this.latched[0] = true
      this.rotate()
    }
    let hit
    for (let i = 1; i <= 4; i++) {
      const threshold = thresholdFor(i)
      if (values[i] < threshold * 0.42) this.latched[i] = false
      if (this.latched[i] || values[i] < threshold) continue
      this.latched[i] = true
      if (this.latched[0]) continue
      const speed = ((values[i] - prev.values[i]) * 1000) / Math.max(8, now - prev.time)
      if (i === 1 && speed < 0.55 / this.sensitivity) continue
      const note = this.strike(i - 1, 0.21 + speed * 0.105, now)
      if (!note) continue
      hit = hit
        ? {
            pitches: [...new Set([...hit.pitches, ...note.pitches])],
            velocity: Math.max(hit.velocity, note.velocity),
          }
        : note
    }
    return hit
  }
}

// Karplus–Strong string with a short noise excitation and a low-pass feedback loop.
export function pluck(samples, rate, midi, random = Math.random, guided = false) {
  const period = Math.round(rate / (440 * 2 ** ((midi - 69) / 12)))
  // Smooth the excitation for a warmer acoustic-string attack rather than a
  // harsh click; the feedback delay still produces the selected pitch.
  let excitation = 0
  for (let i = 0; i < Math.min(period, samples.length); i++) {
    excitation = 0.32 * excitation + 0.68 * (random() * 2 - 1)
    samples[i] = guided ? 0.68 * excitation + 0.32 * Math.sin((2 * Math.PI * i) / period) : excitation
  }
  for (let i = period; i < samples.length; i++) {
    const j = i - period
    samples[i] = (guided ? 0.4992 : 0.496) * (samples[j] + samples[j + 1])
  }
  const attack = Math.max(1, Math.round(rate * (guided ? 0.003 : 0.0015)))
  for (let i = 0; i < samples.length; i++)
    samples[i] *= Math.min(1, i / attack) * (1 - i / samples.length) ** (guided ? 1.3 : 2)
}

function synthesizeFoley(out, rate, kind) {
  const n = out.length
  if (kind === 'ghungroo') {
    const partials = [2840, 3610, 4490, 5720]
    const onsets = [0, 0.011, 0.023]
    for (let i = 0; i < n; i++) {
      const t = i / rate
      let sample = 0
      for (let b = 0; b < onsets.length; b++) {
        const dt = t - onsets[b]
        if (dt < 0) continue
        const env = Math.exp(-dt * 26) * (1 - Math.exp(-dt * 900))
        for (let p = 0; p < partials.length; p++) {
          sample += Math.sin(2 * Math.PI * partials[p] * (1 + b * 0.018) * dt) * env * (0.28 / (p + 1))
        }
      }
      out[i] = clamp(sample, -0.9, 0.9)
    }
    return
  }
  const modes =
    kind === 'bump' || kind === 'clap'
      ? [
          [490, 42, 0.55],
          [960, 58, 0.36],
          [1710, 85, 0.2],
        ]
      : [
          [185, 28, 0.62],
          [590, 48, 0.34],
          [1160, 74, 0.18],
        ]
  for (let i = 0; i < n; i++) {
    const t = i / rate
    const click = Math.exp(-t * 420) * Math.sin(2 * Math.PI * 1400 * t) * 0.25
    let body = 0
    for (const [freq, decay, amp] of modes) {
      body += Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * decay) * amp
    }
    out[i] = clamp(click + body, -0.95, 0.95)
  }
}

export class AudioEngine {
  buffers = new Map()
  async enable() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' })
      this.output = this.ctx.createGain()
      this.output.connect(this.ctx.destination)
    }
    const context = this.ctx
    if (context.state === 'running') return true
    if (this.resuming?.context === context) return this.resuming.promise
    const request = { context, promise: null }
    this.resuming = request
    request.promise = (async () => {
      try {
        await context.resume()
        if (this.ctx !== context || context.state !== 'running') return false
        const pending = this.pendingNote
        if (pending && performance.now() - pending.at <= 400) this.play(pending.event)
        return true
      } catch (error) {
        if (this.ctx !== context || this.resuming !== request) return false
        throw error
      } finally {
        if (this.resuming === request) {
          this.resuming = null
          this.pendingNote = null
        }
      }
    })()
    return request.promise
  }
  volume(level) {
    if (this.output) this.output.gain.setTargetAtTime(level, this.ctx.currentTime, 0.012)
  }
  recording() {
    if (!this.ctx || !this.output) return null
    const destination = this.ctx.createMediaStreamDestination()
    const context = this.ctx
    const output = this.output
    let active = true
    output.connect(destination)
    return {
      stream: destination.stream,
      release() {
        if (!active) return
        active = false
        try {
          if (context.state !== 'closed') output.disconnect(destination)
        } finally {
          for (const track of destination.stream.getTracks()) track.stop()
        }
      },
    }
  }
  play(
    { pitches, velocity, bass, duration, guided = false },
    when = this.ctx?.currentTime,
    destination = this.output,
  ) {
    if (this.ctx?.state !== 'running') {
      // A fresh explicit click may still be unlocking sound while the first
      // gesture arrives. Keep at most its latest note, never auto-resume here.
      if (!this.ctx || this.resuming?.context !== this.ctx) return false
      this.pendingNote = { event: { pitches, velocity, bass, duration, guided }, at: performance.now() }
      return true
    }
    const ctx = this.ctx
    const gain = ctx.createGain()
    gain.gain.value =
      (velocity * (guided ? 0.88 : 0.43)) / Math.sqrt(pitches.length + (bass == null ? 0 : 0.25))
    if (duration) gain.gain.setTargetAtTime?.(0, when + duration * 0.65, duration * 0.18)
    // Only the new guided guitar voice passes through this compressor.
    // Duo field recording and manual guitar keep their original levels.
    if (guided && destination === this.output && ctx.createDynamicsCompressor) {
      if (!this.guidedBus) {
        this.guidedBus = ctx.createDynamicsCompressor()
        this.guidedBus.threshold.value = -14
        this.guidedBus.knee.value = 18
        this.guidedBus.ratio.value = 5
        this.guidedBus.attack.value = 0.003
        this.guidedBus.release.value = 0.12
        this.guidedBus.connect(destination)
      }
      destination = this.guidedBus
    }
    gain.connect(destination)
    const voices = bass == null ? pitches : [...pitches, bass]
    voices.forEach((midi, i) => {
      const key = guided ? `guided:${midi}` : midi
      if (!this.buffers.has(key)) {
        const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * 1.8), ctx.sampleRate)
        pluck(buffer.getChannelData(0), ctx.sampleRate, midi, Math.random, guided)
        this.buffers.set(key, buffer)
      }
      const source = ctx.createBufferSource()
      source.buffer = this.buffers.get(key)
      if (i === pitches.length) {
        const accompaniment = ctx.createGain()
        accompaniment.gain.value = 0.36
        accompaniment.connect(gain)
        source.connect(accompaniment)
        source.start(when)
      } else {
        source.connect(gain)
        source.start(when + i * (guided ? 0.027 : 0.014))
      }
    })
    return true
  }
  playFoley(kind = 'land', strength = 0.5, folkBells = false) {
    if (this.ctx?.state !== 'running' || !this.output) return false
    const ctx = this.ctx
    const now = ctx.currentTime
    const s = clamp(strength, 0.1, 1)

    // Prefer zero-allocation Web Audio modal oscillators in browsers so foley
    // mixes cleanly into output & recordings without touching sample buffers.
    if (typeof ctx.createOscillator === 'function') {
      const modes =
        kind === 'bump' || kind === 'clap'
          ? [
              [490, 0.045, 0.09],
              [960, 0.032, 0.055],
              [1710, 0.02, 0.03],
            ]
          : [
              [185, 0.065, 0.11],
              [590, 0.038, 0.055],
              [1160, 0.024, 0.028],
            ]
      for (const [freq, dur, amp] of modes) {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'triangle'
        osc.frequency.setValueAtTime?.(freq, now)
        osc.frequency.exponentialRampToValueAtTime?.(Math.max(60, freq * 0.72), now + dur)
        const peak = clamp(s * amp, 0.002, 0.22)
        gain.gain.value = peak
        gain.gain.setValueAtTime?.(peak, now)
        gain.gain.exponentialRampToValueAtTime?.(0.0008, now + dur)
        osc.connect(gain)
        gain.connect(this.output)
        osc.start(now)
        osc.stop(now + dur + 0.005)
      }
      if (folkBells) {
        const bellFreqs = [2840, 3610, 4490]
        bellFreqs.forEach((freq, idx) => {
          const onset = now + idx * 0.011
          const dur = 0.12
          const osc = ctx.createOscillator()
          const gain = ctx.createGain()
          osc.type = 'sine'
          osc.frequency.value = freq
          const peak = clamp(s * (0.026 / (idx + 1)), 0.001, 0.08)
          gain.gain.value = peak
          gain.gain.setValueAtTime?.(peak, onset)
          gain.gain.exponentialRampToValueAtTime?.(0.0005, onset + dur)
          osc.connect(gain)
          gain.connect(this.output)
          osc.start(onset)
          osc.stop(onset + dur + 0.005)
        })
      }
      return true
    }

    const trigger = (tag, level, durationSec) => {
      const key = `foley:${tag}`
      if (!this.buffers.has(key)) {
        const buffer = ctx.createBuffer(
          1,
          Math.max(1, Math.round(ctx.sampleRate * durationSec)),
          ctx.sampleRate,
        )
        synthesizeFoley(buffer.getChannelData(0), ctx.sampleRate, tag)
        this.buffers.set(key, buffer)
      }
      const gain = ctx.createGain()
      gain.gain.value = clamp(level, 0.01, 0.36)
      gain.connect(this.output)
      const source = ctx.createBufferSource()
      source.buffer = this.buffers.get(key)
      source.connect(gain)
      source.start(now)
    }
    trigger(kind === 'bump' || kind === 'clap' ? 'bump' : 'land', s * 0.17, 0.1)
    if (folkBells) trigger('ghungroo', s * 0.11, 0.2)
    return true
  }
  backing(on) {
    this.manualBacking = !!on
    if (!this.automaticBacking) this.syncBacking()
  }
  autoBacking(on, beatMs = 0) {
    this.automaticBacking = !!on
    if (on) {
      if (this.timer) this.stopBacking()
      this.recordedFolk ||= new RecordedFolk()
      this.recordedFolk.update(this.ctx, this.output, beatMs)
    } else {
      this.recordedFolk?.stop()
      this.syncBacking()
    }
  }
  backingBeatMs() {
    if (this.automaticBacking) return this.recordedFolk?.beatMs() ?? null
    if (this.backingStart == null || this.ctx?.state !== 'running') return null
    return Math.max(0, (this.ctx.currentTime - this.backingStart) * 1000)
  }
  syncBacking() {
    if (!this.manualBacking || this.automaticBacking || this.ctx?.state !== 'running') {
      this.stopBacking()
      return
    }
    if (this.timer) return
    this.backingStart = this.ctx.currentTime
    this.backingIndex = 0
    this.backingBus = this.ctx.createGain()
    this.backingBus.connect(this.output)
    this.tickBacking()
    this.timer = setInterval(() => this.tickBacking(), 65)
  }
  tickBacking() {
    if (this.ctx?.state !== 'running' || this.backingStart == null) {
      this.stopBacking()
      return
    }
    // This explicitly selected manual accompaniment is independent of the
    // authentic field recording used automatically by the live Duo mode.
    const manual = [48, 67, 72, 55, 74, 67, 48, 69, 65, 55, 74, 64]
    const now = this.ctx.currentTime
    const step = 0.2
    if (this.backingStart + this.backingIndex * step < now - 0.1)
      this.backingIndex = Math.max(this.backingIndex, Math.ceil((now - this.backingStart) / step - 1e-7))
    while (this.backingStart + this.backingIndex * step < now + 0.11) {
      const i = this.backingIndex++
      const when = this.backingStart + i * step
      this.play(
        { pitches: [manual[i % manual.length]], velocity: i % 3 === 0 ? 0.51 : 0.27 },
        when,
        this.backingBus,
      )
    }
  }
  stopBacking() {
    clearInterval(this.timer)
    this.timer = null
    this.backingStart = null
    // Silence already scheduled accompaniment without cutting other notes.
    try {
      this.backingBus?.disconnect()
    } catch {}
    this.backingBus = null
  }
  stop() {
    this.resuming = this.pendingNote = null
    this.manualBacking = this.automaticBacking = false
    this.recordedFolk?.dispose()
    this.stopBacking()
    if (this.ctx && this.ctx.state !== 'closed') this.ctx.close().catch(() => {})
    this.ctx = this.output = this.guidedBus = null
    this.buffers.clear()
  }
}

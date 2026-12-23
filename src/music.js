import { clamp } from './tracking.js'

export const chords = {
  C: [48, 52, 55, 60, 64],
  G: [43, 47, 50, 55, 59, 67],
  Am: [45, 52, 57, 60, 64],
  F: [41, 48, 53, 57, 60, 65],
}
export const progression = Object.keys(chords)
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

  resetInput() {
    this.previous = null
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

  read(local, neutral, now) {
    // Easy play responds to deliberate finger excursions in any direction.
    // Manual mode retains the original downward curl and speed requirements.
    const values = local.map((p, i) =>
      this.assisted ? Math.hypot(p.x - neutral[i].x, p.y - neutral[i].y) : neutral[i].y - p.y,
    )
    const pinch = Math.hypot(local[0].x - local[1].x, local[0].y - local[1].y)
    const neutralPinch = Math.hypot(neutral[0].x - neutral[1].x, neutral[0].y - neutral[1].y)
    const pinchClose = this.assisted ? Math.min(0.26, neutralPinch * 0.65) : 0.26
    const pinchOpen = this.assisted ? Math.min(0.45, neutralPinch * 0.82) : 0.45
    const thresholdFor = (i) =>
      (this.assisted ? (i === 1 ? 0.25 : 0.26) : i === 1 ? 0.29 : 0.38) / this.sensitivity
    const prev = this.previous
    this.previous = { values, time: now }
    if (!prev || now - prev.time > 250) {
      this.latched = values.map((v, i) => v >= thresholdFor(i) * 0.42)
      this.latched[0] = pinch < (this.assisted ? pinchClose : 0.4)
      return
    }
    if (pinch > pinchOpen) this.latched[0] = false
    if (pinch < pinchClose && !this.latched[0]) {
      this.latched[0] = true
      this.rotate()
    }
    let hit
    for (let i = 1; i <= 4; i++) {
      const threshold = thresholdFor(i)
      if (values[i] < threshold * 0.42) this.latched[i] = false
      if (this.latched[i] || values[i] < threshold) continue
      this.latched[i] = true
      if (this.latched[0] && (!this.assisted || i === 1)) continue
      const speed = ((values[i] - prev.values[i]) * 1000) / Math.max(8, now - prev.time)
      if (!this.assisted && i === 1 && speed < 0.55 / this.sensitivity) continue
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
export function pluck(samples, rate, midi, random = Math.random) {
  const period = Math.round(rate / (440 * 2 ** ((midi - 69) / 12)))
  // Smooth the excitation for a warmer acoustic-string attack rather than a
  // harsh click; the feedback delay still produces the selected pitch.
  let excitation = 0
  for (let i = 0; i < Math.min(period, samples.length); i++) {
    excitation = 0.32 * excitation + 0.68 * (random() * 2 - 1)
    samples[i] = excitation
  }
  for (let i = period; i < samples.length; i++) {
    const j = i - period
    samples[i] = 0.496 * (samples[j] + samples[j + 1])
  }
  const attack = Math.max(1, Math.round(rate * 0.0015))
  for (let i = 0; i < samples.length; i++)
    samples[i] *= Math.min(1, i / attack) * (1 - i / samples.length) ** 2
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
    if (context.state !== 'running') await context.resume()
    return this.ctx === context && context.state === 'running'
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
  play({ pitches, velocity }, when = this.ctx?.currentTime) {
    if (this.ctx?.state !== 'running') return false
    const ctx = this.ctx
    const gain = ctx.createGain()
    gain.gain.value = (velocity * 0.43) / Math.sqrt(pitches.length)
    gain.connect(this.output)
    pitches.forEach((midi, i) => {
      if (!this.buffers.has(midi)) {
        const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * 1.8), ctx.sampleRate)
        pluck(buffer.getChannelData(0), ctx.sampleRate, midi)
        this.buffers.set(midi, buffer)
      }
      const source = ctx.createBufferSource()
      source.buffer = this.buffers.get(midi)
      source.connect(gain)
      source.start(when + i * 0.014)
    })
    return true
  }
  backing(on) {
    clearInterval(this.timer)
    if (!on || !this.ctx) return
    const tune = [48, 67, 72, 55, 74, 67, 48, 69, 65, 55, 62, 64]
    let i = 0,
      time = this.ctx.currentTime
    const tick = () => {
      const now = this.ctx.currentTime
      if (time < now - 0.1) time = now
      while (time < now + 0.11) {
        this.play({ pitches: [tune[i]], velocity: i % 3 === 0 ? 0.51 : 0.27 }, time)
        i = (i + 1) % tune.length
        time += 0.2
      }
    }
    tick()
    this.timer = setInterval(tick, 65)
  }
  stop() {
    clearInterval(this.timer)
    if (this.ctx && this.ctx.state !== 'closed') this.ctx.close().catch(() => {})
    this.ctx = this.output = null
    this.buffers.clear()
  }
}

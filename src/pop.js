// Original procedural instrumental for Puppet Studio. No third-party
// composition, samples, soundfonts or audio asset is used.
export const popBeatMs = 600
export const popLoopBeats = 16
export const popLoopSeconds = (popBeatMs * popLoopBeats) / 1000

const beat = popBeatMs / 1000
const tau = 2 * Math.PI
const pitch = (midi) => 440 * 2 ** ((midi - 69) / 12)
const shapes = [
  { chord: [57, 60, 64, 67], bass: [45, 45, 52, 43] },
  { chord: [53, 57, 60, 64], bass: [41, 41, 48, 52] },
  { chord: [55, 60, 64, 67], bass: [48, 48, 55, 47] },
  { chord: [55, 59, 62, 69], bass: [43, 43, 50, 52] },
]
const melodies = [
  [
    [0.5, 69, 0.48],
    [1.25, 72, 0.42],
    [2, 76, 0.62],
    [3.25, 74, 0.36],
  ],
  [
    [0.25, 72, 0.48],
    [1.5, 69, 0.41],
    [2.25, 65, 0.5],
    [3, 67, 0.42],
  ],
  [
    [0.5, 67, 0.51],
    [1.5, 72, 0.4],
    [2.25, 76, 0.62],
    [3, 79, 0.4],
  ],
  [
    [0.25, 74, 0.45],
    [1.25, 71, 0.51],
    [2, 69, 0.48],
    [3, 67, 0.64],
  ],
]
const cap = (value) => Math.max(0, Math.min(1, value))
function shape(time, duration, attack, release) {
  return cap(time / attack) * cap((duration - time) / release)
}

// Retain the same time grid at any sample rate and render at 24kHz in the app
// to keep the cached stereo loop under 2MB. AudioContext handles resampling.
export function makePopLoop(sampleRate = 24000) {
  const length = Math.round(sampleRate * popLoopSeconds)
  const left = new Float32Array(length),
    right = new Float32Array(length)
  let seed = 0x424ac77c
  const noise = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 31 - 1
  const mix = (when, duration, pan, sample) => {
    const start = Math.round(when * sampleRate)
    const end = Math.min(length, start + Math.ceil(duration * sampleRate))
    const l = Math.cos((pan + 1) * Math.PI * 0.25)
    const r = Math.sin((pan + 1) * Math.PI * 0.25)
    for (let i = start; i < end; i++) {
      const v = sample((i - start) / sampleRate)
      left[i] += v * l
      right[i] += v * r
    }
  }
  function kick(at, amount) {
    mix(at, 0.26, 0, (t) => {
      const sweep = 48 * t + 3.2 * (1 - Math.exp(-t / 0.033))
      return shape(t, 0.26, 0.004, 0.06) * Math.sin(tau * sweep) * Math.exp(-t / 0.078) * amount
    })
  }
  function snare(at, amount) {
    let skin = 0
    mix(at, 0.2, 0.12, (t) => {
      const n = noise()
      skin = skin * 0.73 + n * 0.27
      const body = 0.38 * Math.sin(tau * 170 * t) * Math.exp(-t / 0.029)
      const brush = (n - skin) * (Math.exp(-t / 0.043) + 0.26 * Math.exp(-(((t - 0.012) / 0.004) ** 2)))
      return shape(t, 0.2, 0.004, 0.07) * (body + brush) * amount
    })
  }
  function shaker(at, amount, pan) {
    let warmth = 0
    mix(at, 0.085, pan, (t) => {
      const n = noise()
      warmth = warmth * 0.75 + n * 0.25
      return (n - warmth) * shape(t, 0.085, 0.009, 0.045) * Math.exp(-t / 0.022) * amount
    })
  }
  function synth(at, midi, duration, amount, pan, voice) {
    const hz = pitch(midi)
    mix(at, duration, pan, (t) => {
      const angle = hz * tau * t
      if (voice === 'pad') {
        const sound = Math.sin(angle) * 0.68 + Math.sin(angle * 1.0037 + 0.25) * 0.24
        return shape(t, duration, 0.065, 0.23) * sound * amount
      }
      if (voice === 'bass') {
        const sound = Math.sin(angle) * 0.73 + Math.sin(angle * 2) * 0.2 + Math.sin(angle * 3) * 0.07
        return shape(t, duration, 0.01, 0.095) * sound * Math.exp(-t / 0.42) * amount
      }
      const sound = Math.sin(angle + 0.7 * Math.exp(-t / 0.09) * Math.sin(angle * 2))
      return shape(t, duration, 0.012, 0.135) * sound * Math.exp(-t / 0.27) * amount
    })
  }
  for (const [bar, { chord, bass }] of shapes.entries()) {
    const start = bar * 4 * beat
    for (const [offset, strength] of [
      [0, 1],
      [1.5, 0.63],
      [2, 0.94],
      [3.25, 0.57],
    ])
      kick(start + offset * beat, 0.32 * strength)
    for (const offset of [1, 3]) snare(start + offset * beat, 0.14)
    for (let step = 0; step < 8; step++)
      shaker(start + step * beat * 0.5, step % 2 ? 0.068 : 0.042, step % 2 ? -0.39 : 0.41)
    for (const [i, note] of chord.entries()) {
      synth(start + i * 0.014, note, 2.28, 0.025, (i - 1.5) * 0.37, 'pad')
      synth(start + 0.75 * beat + i * 0.022, note + 12, 0.36, 0.03, (1.5 - i) * 0.34, 'key')
      synth(start + 2.5 * beat + i * 0.018, note + 12, 0.38, 0.027, (1.5 - i) * 0.34, 'key')
    }
    for (const [i, offset] of [0, 1.5, 2, 3.4].entries())
      synth(start + offset * beat, bass[i], i === 3 ? 0.31 : 0.51, i === 0 ? 0.165 : 0.135, 0, 'bass')
    for (const [i, [offset, note, duration]] of melodies[bar].entries()) {
      const at = start + offset * beat
      synth(at, note, duration, 0.096 + (i % 2 ? 0 : 0.012), -0.2, 'key')
      synth(at + 0.225, note, duration * 0.72, 0.026, 0.52, 'key')
    }
  }
  const edge = Math.round(sampleRate * 0.012)
  for (let i = 0; i < length; i++) {
    const envelope = Math.min(1, i / edge, (length - 1 - i) / edge)
    left[i] = Math.tanh(left[i] * 1.35) * envelope
    right[i] = Math.tanh(right[i] * 1.35) * envelope
  }
  return [left, right]
}

export class SoloPop {
  context = null
  buffer = null
  failed = false
  source = null
  gain = null
  startTime = 0
  startBeat = 0

  // Optional prewarm after the explicit camera/audio click, before the
  // hand is acquired. This allocates PCM but never creates a live source.
  prepare(context) {
    if (context?.state !== 'running') return false
    if (context !== this.context) {
      this.dispose()
      this.context = context
    }
    if (this.failed) return false
    if (this.buffer) return true
    try {
      const sampleRate = 24000
      const channels = makePopLoop(sampleRate)
      const buffer = context.createBuffer(2, channels[0].length, sampleRate)
      channels.forEach((data, i) => buffer.getChannelData(i).set(data))
      this.buffer = buffer
      return true
    } catch {
      this.failed = true
      return false
    }
  }

  update(context, destination, beatMs) {
    if (!destination || !this.prepare(context)) {
      this.stop()
      return false
    }
    if (this.source) return true
    try {
      const source = context.createBufferSource()
      const gain = context.createGain()
      this.source = source
      this.gain = gain
      source.buffer = this.buffer
      source.loop = true
      source.loopStart = 0
      source.loopEnd = popLoopSeconds
      source.connect(gain)
      gain.connect(destination)
      gain.gain.value = 0
      gain.gain.setTargetAtTime(0.83, context.currentTime, 0.012)
      this.startTime = context.currentTime
      this.startBeat = Number.isFinite(beatMs) ? Math.max(0, beatMs) : 0
      source.start(this.startTime, (this.startBeat / 1000) % popLoopSeconds)
      return true
    } catch {
      this.stop()
      this.failed = true
      return false
    }
  }

  beatMs() {
    if (!this.source || this.context?.state !== 'running') return null
    return this.startBeat + (this.context.currentTime - this.startTime) * 1000
  }

  stop() {
    const source = this.source,
      gain = this.gain
    this.source = this.gain = null
    try {
      source?.stop()
    } catch {}
    try {
      source?.disconnect()
    } catch {}
    try {
      gain?.disconnect()
    } catch {}
  }

  dispose() {
    this.stop()
    this.context = this.buffer = null
    this.failed = false
  }
}

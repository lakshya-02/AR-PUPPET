// Original folk-inspired eight-beat instrumental pattern. A 100 BPM pulse
// and three subdivisions per beat align with Duo's shared dancer phase.
const rhythm = [
  ['low high bell', '', 'high'],
  ['low', 'high', ''],
  ['high bell', '', 'low'],
  ['high', '', 'high'],
  ['low high bell', '', 'high'],
  ['low', 'high', ''],
  ['low high bell', '', 'high'],
  ['high', 'bell', 'high'],
]
// Original D-major pentatonic call/answer, sustained reed rather than guitar.
const phrase = new Map([
  [0, [62, 0.47]],
  [3, [66, 0.34]],
  [5, [64, 0.17]],
  [6, [69, 0.48]],
  [9, [71, 0.33]],
  [11, [69, 0.17]],
  [12, [66, 0.47]],
  [15, [64, 0.34]],
  [17, [66, 0.16]],
  [18, [62, 0.46]],
  [21, [57, 0.33]],
  [23, [62, 0.16]],
])
export function folkEvents(step) {
  const slot = ((step % 24) + 24) % 24
  const beat = Math.floor(slot / 3),
    subdivision = slot % 3
  const downbeat = beat === 0 || beat === 4
  const events = rhythm[beat][subdivision]
    .split(' ')
    .filter(Boolean)
    .map((kind) => ({
      kind,
      duration: kind === 'low' ? 0.34 : kind === 'high' ? 0.22 : 0.36,
      velocity:
        kind === 'low' ? (downbeat ? 0.82 : 0.58) : kind === 'high' ? (downbeat ? 0.5 : 0.33) : 0.26,
    }))
  const note = phrase.get(slot)
  if (note)
    events.push({
      kind: 'reed',
      midi: note[0],
      duration: note[1],
      velocity: subdivision === 0 ? 0.37 : 0.27,
    })
  return events
}
export const folkGain = (event) => event.velocity * 0.43

// Procedural instruments: low/high skin-drum resonances with short slap/noise,
// metallic inharmonic cymbal partials, and a sustained buzzing reed with slight
// vibrato and pitch scoop. No samples, external audio or recorded songs.
export function synthFolk(event, rate, random = Math.random) {
  const output = new Float32Array(Math.ceil(rate * event.duration))
  const tau = 2 * Math.PI
  let phase = 0,
    previousNoise = 0
  for (let i = 0; i < output.length; i++) {
    const t = i / rate
    const remaining = Math.max(0, event.duration - t)
    let sample = 0
    if (event.kind === 'reed') {
      const pitch = 440 * 2 ** ((event.midi - 69) / 12)
      const bend = 1 - 0.022 * Math.exp(-t * 32) + 0.005 * Math.sin(tau * 5.2 * t)
      phase += (tau * pitch * bend) / rate
      const reed =
        0.64 * Math.sin(phase) +
        0.23 * Math.sin(2 * phase) +
        0.2 * Math.sin(3 * phase) +
        0.08 * Math.sin(5 * phase)
      const attack = Math.min(1, t / 0.025),
        release = Math.min(1, remaining / 0.075)
      sample = reed * attack * release * (0.94 + 0.06 * Math.sin(tau * 3.8 * t))
    } else if (event.kind === 'bell') {
      sample =
        (0.42 * Math.sin(tau * 1630 * t) * Math.exp(-t * 9) +
          0.3 * Math.sin(tau * 2408 * t) * Math.exp(-t * 13) +
          0.17 * Math.sin(tau * 3375 * t) * Math.exp(-t * 18) +
          0.07 * Math.sin(tau * 4722 * t) * Math.exp(-t * 26)) *
        Math.min(1, t / 0.0015)
    } else {
      const low = event.kind === 'low'
      phase += (tau * (low ? 73 + 85 * Math.exp(-t * 28) : 174 + 120 * Math.exp(-t * 39))) / rate
      const noise = random() * 2 - 1
      const slap = noise - previousNoise * 0.65
      previousNoise = noise
      sample =
        (0.75 * Math.sin(phase) * Math.exp(-t * (low ? 10 : 22)) +
          0.18 * Math.sin(phase * 2.05) * Math.exp(-t * (low ? 25 : 36)) +
          (low ? 0.1 : 0.25) * slap * Math.exp(-t * 75)) *
        Math.min(1, t / 0.002)
    }
    output[i] = Math.max(-1, Math.min(1, sample * Math.min(1, remaining / 0.025)))
  }
  return output
}

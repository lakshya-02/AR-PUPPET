import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  RecordedFolk,
  folkLoopSeconds,
  folkLoopBeats,
  folkBeatMs,
  folkAudioUrl,
} from '../src/folk-track.js'
const settle = () => new Promise((resolve) => setImmediate(resolve))
function fixture() {
  const sources = [],
    gains = [],
    decoded = [],
    requests = []
  const ctx = {
    state: 'running',
    currentTime: 10,
    decodeAudioData(bytes) {
      return new Promise((resolve) => decoded.push({ bytes, resolve }))
    },
    createBufferSource() {
      const source = {
        starts: [],
        stops: 0,
        disconnects: 0,
        connect() {},
        start(...args) {
          this.starts.push(args)
        },
        stop() {
          this.stops++
        },
        disconnect() {
          this.disconnects++
        },
      }
      sources.push(source)
      return source
    },
    createGain() {
      const gain = {
        gain: { value: 0, setTargetAtTime() {} },
        connected: null,
        disconnects: 0,
        connect(destination) {
          this.connected = destination
        },
        disconnect() {
          this.disconnects++
        },
      }
      gains.push(gain)
      return gain
    },
  }
  const track = new RecordedFolk((url) => new Promise((resolve) => requests.push({ url, resolve })))
  const destination = {}
  return { ctx, track, destination, sources, gains, decoded, requests }
}
const response = { ok: true, arrayBuffer: async () => new ArrayBuffer(1) }
test('bundled source has exact measured 16-beat PCM sample count', () => {
  const wav = readFileSync(new URL('../public/audio/duo-shilpgram-4-loop.wav', import.meta.url))
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
  let offset = 12,
    format,
    data
  while (offset + 8 <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4),
      size = wav.readUInt32LE(offset + 4)
    if (id === 'fmt ') format = wav.subarray(offset + 8, offset + 8 + size)
    if (id === 'data') data = wav.subarray(offset + 8, offset + 8 + size)
    offset += 8 + size + (size % 2)
  }
  assert.equal(format.readUInt16LE(0), 1)
  assert.equal(format.readUInt16LE(2), 2)
  assert.equal(format.readUInt32LE(4), 48000)
  assert.equal(format.readUInt16LE(14), 16)
  assert.equal(data.length / 4, 374736)
  assert.equal(folkLoopSeconds, 374736 / 48000)
  assert.equal(folkLoopBeats, 16)
  assert.equal(folkBeatMs, 7807 / 16)
})
test('one local loop starts on current visual phase and resumes cached at the new phase', async () => {
  const { ctx, track, destination, sources, gains, requests, decoded } = fixture()
  ctx.state = 'suspended'
  track.update(ctx, destination, 0)
  await settle()
  assert.equal(requests.length, 0)
  ctx.state = 'running'
  track.update(ctx, destination, 0)
  track.update(ctx, destination, 100)
  await settle()
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, folkAudioUrl)
  requests[0].resolve(response)
  await settle()
  assert.equal(decoded.length, 1)
  decoded[0].resolve({ duration: folkLoopSeconds })
  await settle()
  assert.equal(sources.length, 0, 'decode alone must never start')
  track.update(ctx, destination, 8400)
  track.update(ctx, destination, 8500)
  assert.equal(sources.length, 1)
  assert.equal(sources[0].loop, true)
  assert.equal(sources[0].loopEnd, folkLoopSeconds)
  assert.ok(Math.abs(sources[0].starts[0][1] - 0.593) < 1e-6)
  assert.equal(gains[0].connected, destination)
  assert.equal(track.beatMs(), 8400)
  track.stop()
  track.stop()
  assert.equal(sources[0].stops, 1)
  assert.equal(gains[0].disconnects, 1)
  assert.equal(track.beatMs(), null)
  track.update(ctx, destination, 9600)
  assert.equal(requests.length, 1)
  assert.equal(sources.length, 2)
  assert.ok(Math.abs(sources[1].starts[0][1] - 1.793) < 1e-6)
  track.dispose()
  assert.equal(sources[1].stops, 1)
})
test('loss and rapid recovery invalidate an in-flight decode and cannot resurrect a source', async () => {
  const { ctx, track, destination, requests, decoded, sources } = fixture()
  track.update(ctx, destination, 0)
  await settle()
  requests[0].resolve(response)
  await settle()
  track.stop()
  track.update(ctx, destination, 1000)
  await settle()
  requests[1].resolve(response)
  await settle()
  assert.equal(decoded.length, 2)
  decoded[0].resolve({ duration: folkLoopSeconds })
  await settle()
  track.update(ctx, destination, 1100)
  assert.equal(sources.length, 0)
  decoded[1].resolve({ duration: folkLoopSeconds })
  await settle()
  track.update(ctx, destination, 1200)
  assert.equal(sources.length, 1)
  track.dispose()
})
test('failed asset stays silent and never falls back to synthetic playback', async () => {
  const { ctx, track, destination, requests, sources } = fixture()
  track.update(ctx, destination, 0)
  await settle()
  requests[0].resolve({ ok: false })
  await settle()
  track.update(ctx, destination, 500)
  await settle()
  assert.equal(requests.length, 1)
  assert.equal(sources.length, 0)
  assert.equal(track.beatMs(), null)
})

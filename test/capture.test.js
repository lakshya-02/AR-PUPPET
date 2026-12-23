import { test } from 'node:test'
import assert from 'node:assert/strict'
import { track } from '../src/capture.js'

test('worker releases immediately to newest displayed frame without a queue or duplicate captures', async (t) => {
  let worker,
    callback,
    nextId = 0,
    cancelled = 0,
    ready = 0,
    cleared = 0,
    failed = 0
  let handsCount = 1,
    displayedTime = 0
  const posted = [],
    results = [],
    bitmaps = []
  const video = {
    readyState: 2,
    currentTime: 0,
    videoWidth: 640,
    videoHeight: 480,
    requestVideoFrameCallback(fn) {
      callback = fn
      return ++nextId
    },
    cancelVideoFrameCallback(id) {
      cancelled = id
      callback = null
    },
  }
  const previousWorker = globalThis.Worker
  const previousBitmap = globalThis.createImageBitmap
  globalThis.Worker = class {
    constructor() {
      worker = this
    }
    postMessage(value) {
      posted.push(value)
    }
    terminate() {
      this.terminated = true
    }
  }
  globalThis.createImageBitmap = async () => {
    const bitmap = {
      time: displayedTime,
      close() {
        this.closed = true
      },
    }
    bitmaps.push(bitmap)
    return bitmap
  }
  t.after(() => {
    if (previousWorker) globalThis.Worker = previousWorker
    else delete globalThis.Worker
    if (previousBitmap) globalThis.createImageBitmap = previousBitmap
    else delete globalThis.createImageBitmap
  })
  const stop = track(
    video,
    () => handsCount,
    () => cleared++,
    () => ready++,
    (...v) => results.push(v),
    () => failed++,
  )
  t.after(stop)
  worker.onmessage({ data: { ready: true } })
  await Promise.resolve()
  assert.equal(ready, 1)
  assert.equal(posted.length, 0, 'wait for first presented video frame')
  const frame = async (time) => {
    displayedTime = video.currentTime = time
    callback(0, { mediaTime: time })
    await Promise.resolve()
  }
  await frame(0)
  await frame(0.033)
  await frame(0.066)
  assert.equal(posted.length, 1, 'no intermediate frame queued')
  worker.onmessage({ data: { hands: [], numHands: 1 } })
  await Promise.resolve()
  assert.equal(posted.length, 2, 'latest skipped frame submitted immediately on result')
  assert.equal(posted[1].image.time, 0.066)
  assert.equal(results.length, 1)
  assert.equal(results[0][1], 640)
  assert.equal(results[0][2], 480)
  assert.ok(results[0][3] >= 0 && Number.isFinite(results[0][4]))
  video.currentTime = 0.087 // advancing playback clock, no newly displayed frame
  worker.onmessage({ data: { hands: [], numHands: 1 } })
  await Promise.resolve()
  assert.equal(posted.length, 2, 'same displayed frame never captured twice')
  await frame(0.1)
  handsCount = 2
  await frame(0.133)
  worker.onmessage({ data: { hands: [], numHands: 1 } })
  await Promise.resolve()
  assert.equal(results.length, 2, 'old mode result is not delivered')
  assert.equal(posted.at(-1).numHands, 2)
  assert.equal(posted.at(-1).image.time, 0.133)
  assert.equal(cleared, 1)
  assert.equal(failed, 0)
  stop()
  assert.ok(worker.terminated)
  assert.ok(cancelled > 0)
  worker.onmessage({ data: { hands: [], numHands: 2 } })
  assert.equal(results.length, 2, 'late shutdown message is ignored')
})

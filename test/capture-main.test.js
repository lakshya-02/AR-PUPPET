import { test } from 'node:test'
import assert from 'node:assert/strict'
import { needsMainTracking, track } from '../src/capture.js'
import { trackOnMain } from '../src/capture-main.js'

test('iOS browser variants and desktop-mode iPad use local DOM tracking, Android and desktop retain worker', () => {
  assert.equal(
    needsMainTracking({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1',
    }),
    true,
  )
  assert.equal(
    needsMainTracking({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) CriOS/131.0 Mobile Safari/604.1',
    }),
    true,
  )
  assert.equal(
    needsMainTracking({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X)',
      platform: 'MacIntel',
      maxTouchPoints: 5,
    }),
    true,
  )
  assert.equal(
    needsMainTracking({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari',
      platform: 'MacIntel',
      maxTouchPoints: 0,
    }),
    false,
  )
  assert.equal(
    needsMainTracking({
      userAgent: 'Mozilla/5.0 Android Chrome Mobile Safari',
      platform: 'Linux armv8l',
      maxTouchPoints: 5,
    }),
    false,
  )
})

function fixture(t) {
  let callback,
    now = 0,
    id = 0,
    cancelled = 0,
    closes = 0,
    draws = 0,
    detects = 0,
    count = 1,
    ready = 0,
    clears = 0,
    errors = 0
  const received = [],
    settings = []
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({
      drawImage() {
        draws++
      },
    }),
  }
  const definitions = {
    document: { createElement: () => canvas },
    performance: { now: () => now },
  }
  for (const [name, value] of Object.entries(definitions)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
    t.after(() =>
      original ? Object.defineProperty(globalThis, name, original) : delete globalThis[name],
    )
  }
  const video = {
    readyState: 2,
    videoWidth: 640,
    videoHeight: 480,
    currentTime: 0,
    requestVideoFrameCallback(fn) {
      callback = fn
      return ++id
    },
    cancelVideoFrameCallback() {
      cancelled++
      callback = null
    },
  }
  const value = {
    async setOptions(option) {
      settings.push(option.numHands)
    },
    detectForVideo(input, time) {
      assert.equal(input, canvas)
      assert.equal(time, now)
      detects++
      return {
        landmarks: [[{ x: 0.5, y: 0.5, z: 0 }]],
        handedness: [[{ categoryName: 'Right', score: 0.9 }]],
      }
    },
    close() {
      closes++
    },
  }
  const args = [
    video,
    () => count,
    () => clears++,
    () => ready++,
    (...r) => received.push(r),
    () => errors++,
  ]
  return {
    args,
    video,
    canvas,
    value,
    received,
    settings,
    counts: () => ({ ready, clears, errors, closes, cancelled, detects, draws }),
    async tick(t, mediaTime, currentTime = mediaTime, presentedFrames) {
      now = t
      video.currentTime = currentTime
      await callback(t, { mediaTime, presentedFrames })
    },
    setNow(t) {
      now = t
    },
    setCount(n) {
      count = n
    },
  }
}

test('DOM tracker processes one presented camera frame at a time at 15Hz, resets options and cleans up', async (t) => {
  const f = fixture(t)
  const stop = trackOnMain(...f.args, async () => f.value)
  t.after(stop)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(f.counts().ready, 1)
  await f.tick(0, 0)
  await f.tick(33, 0.033)
  await f.tick(70, 0.033)
  await f.tick(72, 0.072)
  assert.equal(f.received.length, 2)
  assert.deepEqual(f.settings, [1])
  assert.equal(f.received[0][0][0].label, 'Right')
  assert.deepEqual(f.received[0].slice(1, 3), [640, 480])
  f.setCount(2)
  await f.tick(150, 0.15)
  assert.deepEqual(f.settings, [1, 2])
  assert.equal(f.received.length, 3)
  stop()
  stop()
  assert.deepEqual(f.counts(), {
    ready: 1,
    clears: 1,
    errors: 0,
    closes: 1,
    cancelled: 1,
    detects: 3,
    draws: 3,
  })
})

test('stop while the lazy detector loads closes its eventual value without emitting callbacks', async (t) => {
  const f = fixture(t)
  let resolve
  const loading = new Promise((r) => {
    resolve = r
  })
  const stop = trackOnMain(...f.args, () => loading)
  stop()
  resolve(f.value)
  await new Promise((r) => setImmediate(r))
  assert.equal(f.counts().closes, 1)
  assert.equal(f.counts().ready, 0)
  assert.equal(f.counts().errors, 0)
})

test('worker error switches once to the lazy DOM detector and ignores terminated worker events', async (t) => {
  const f = fixture(t)
  let worker,
    terminated = 0,
    loads = 0
  for (const [name, value] of Object.entries({
    Worker: class {
      constructor() {
        worker = this
      }
      terminate() {
        terminated++
      }
    },
    createImageBitmap: async () => ({ close() {} }),
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
    t.after(() =>
      original ? Object.defineProperty(globalThis, name, original) : delete globalThis[name],
    )
  }
  const stop = track(...f.args, async () => {
    loads++
    return f.value
  })
  t.after(stop)
  worker.onmessage({ data: { error: true } })
  worker.onmessage({ data: { error: true } })
  await new Promise((r) => setImmediate(r))
  assert.equal(terminated, 1)
  assert.equal(loads, 1)
  assert.equal(f.counts().ready, 1)
  await f.tick(80, 0.08)
  assert.equal(f.received.length, 1)
  stop()
  assert.equal(f.counts().closes, 1)
  assert.equal(f.counts().errors, 0)
})

test('a stalled video-frame callback switches once to bounded RAF without stale callbacks', async (t) => {
  const f = fixture(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const diagnostics = []
  let raf,
    cancelledRaf = 0
  const previousRaf = globalThis.requestAnimationFrame
  const previousCancel = globalThis.cancelAnimationFrame
  globalThis.requestAnimationFrame = (fn) => {
    raf = fn
    return 999
  }
  globalThis.cancelAnimationFrame = () => {
    cancelledRaf++
  }
  t.after(() => {
    if (previousRaf) globalThis.requestAnimationFrame = previousRaf
    else delete globalThis.requestAnimationFrame
    if (previousCancel) globalThis.cancelAnimationFrame = previousCancel
    else delete globalThis.cancelAnimationFrame
  })
  const stop = trackOnMain(
    ...f.args,
    async () => f.value,
    (phase) => diagnostics.push(phase),
  )
  t.after(stop)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(f.counts().ready, 1)
  t.mock.timers.tick(600)
  assert.equal(f.counts().cancelled, 1)
  assert.ok(diagnostics.includes('main: frame callback fallback'))
  f.video.currentTime = 0.6
  await raf(600)
  assert.equal(f.received.length, 1)
  await raf(700)
  assert.equal(f.received.length, 1, 'same video time is not inferred again')
  stop()
  assert.equal(cancelledRaf, 1)
  assert.equal(f.counts().closes, 1)
})

test('twelve empty canvas results probe direct video without double inference or losing the working source', async (t) => {
  const f = fixture(t)
  let direct = 0,
    canvas = 0
  f.value.detectForVideo = (input) => {
    if (input === f.video) {
      direct++
      return {
        landmarks: [[{ x: 0.5, y: 0.5, z: 0 }]],
        handedness: [[{ categoryName: 'Right', score: 0.9 }]],
      }
    }
    assert.equal(input, f.canvas)
    canvas++
    return { landmarks: [], handedness: [] }
  }
  const phases = []
  const stop = trackOnMain(
    ...f.args,
    async () => f.value,
    (phase) => phases.push(phase),
  )
  t.after(stop)
  await new Promise((resolve) => setImmediate(resolve))
  for (let i = 0; i < 14; i++) await f.tick(i * 70, i * 0.07)
  assert.equal(canvas, 12)
  assert.equal(direct, 2)
  assert.equal(f.received.length, 14)
  assert.equal(f.received.at(-1)[0].length, 1)
  assert.ok(phases.includes('main: probing direct video'))
})

test('advancing camera playback recovers when rVFC repeats the same media time', async (t) => {
  const f = fixture(t)
  const diagnostics = []
  let raf
  const descriptors = ['requestAnimationFrame', 'cancelAnimationFrame'].map((name) => [
    name,
    Object.getOwnPropertyDescriptor(globalThis, name),
  ])
  Object.defineProperty(globalThis, 'requestAnimationFrame', {
    configurable: true,
    value: (fn) => ((raf = fn), 999),
  })
  Object.defineProperty(globalThis, 'cancelAnimationFrame', { configurable: true, value: () => {} })
  const stop = trackOnMain(
    ...f.args,
    async () => f.value,
    (phase) => diagnostics.push(phase),
  )
  t.after(() => {
    stop()
    for (const [name, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else delete globalThis[name]
    }
  })
  await new Promise((resolve) => setImmediate(resolve))
  // Metadata repeats, but a camera clock and actual playback continue.
  await f.tick(0, 0)
  for (let i = 1; i <= 10 && !raf; i++) await f.tick(i * 70, 0, i * 0.07)
  assert.ok(raf, 'switch to a bounded fallback rather than silently skipping every frame')
  f.video.currentTime = 0.8
  await raf(800)
  assert.equal(f.received.length, 2)
  assert.ok(diagnostics.some((value) => value.includes('frame clock fallback')))
  stop()
})

test('a transient direct video input error does not permanently disable the viable source', async (t) => {
  const f = fixture(t)
  let direct = 0,
    canvas = 0
  f.value.detectForVideo = (input) => {
    if (input === f.video) {
      direct++
      if (direct === 1) throw new DOMException('transient video texture error', 'InvalidStateError')
      return {
        landmarks: [[{ x: 0.5, y: 0.5, z: 0 }]],
        handedness: [[{ categoryName: 'Right', score: 0.9 }]],
      }
    }
    canvas++
    return { landmarks: [], handedness: [] }
  }
  const stop = trackOnMain(...f.args, async () => f.value)
  t.after(stop)
  await new Promise((resolve) => setImmediate(resolve))
  for (let i = 0; i < 75; i++) await f.tick(i * 70, i * 0.07)
  assert.ok(direct >= 2, 'retry the alternate input after a bounded cooldown')
  assert.ok(
    f.received.some(([hands]) => hands.length === 1),
    'usable fallback source eventually produces observations',
  )
  assert.ok(canvas >= 12)
  assert.equal(f.counts().errors, 0)
})

test('increasing presented frame counters work even when mediaTime is unchanged', async (t) => {
  const f = fixture(t)
  const stop = trackOnMain(...f.args, async () => f.value)
  t.after(stop)
  await new Promise((resolve) => setImmediate(resolve))
  await f.tick(0, 0, 0, 1)
  await f.tick(70, 0, 0.07, 2)
  await f.tick(140, 0, 0.14, 2)
  await f.tick(210, 0, 0.21, 3)
  assert.equal(f.received.length, 3)
  assert.equal(f.counts().errors, 0)
})

test('source dimensions can change during a live session without stale hand coordinates', async (t) => {
  const f = fixture(t)
  const stop = trackOnMain(...f.args, async () => f.value)
  t.after(stop)
  await new Promise((resolve) => setImmediate(resolve))
  await f.tick(0, 0)
  f.video.videoWidth = 480
  f.video.videoHeight = 640
  await f.tick(80, 0.08)
  assert.deepEqual(
    f.received.map((result) => result.slice(1, 3)),
    [
      [640, 480],
      [480, 640],
    ],
  )
  assert.equal(f.counts().clears, 2)
})

test('a stalled frame source after successful inference reports failure and closes rather than silently waiting', async (t) => {
  const f = fixture(t)
  let raf, failure
  const descriptors = ['requestAnimationFrame', 'cancelAnimationFrame'].map((name) => [
    name,
    Object.getOwnPropertyDescriptor(globalThis, name),
  ])
  Object.defineProperty(globalThis, 'requestAnimationFrame', {
    configurable: true,
    value: (fn) => ((raf = fn), 999),
  })
  Object.defineProperty(globalThis, 'cancelAnimationFrame', { configurable: true, value: () => {} })
  f.args[5] = (reason) => {
    failure = reason
  }
  const stop = trackOnMain(...f.args, async () => f.value)
  t.after(() => {
    stop()
    for (const [name, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else delete globalThis[name]
    }
  })
  await new Promise((resolve) => setImmediate(resolve))
  await f.tick(0, 0)
  await f.tick(610, 0)
  assert.ok(raf)
  f.setNow(11000)
  await raf(11000)
  assert.equal(failure, 'main/frame-stalled')
  assert.equal(f.counts().closes, 1)
  assert.equal(f.received.length, 1)
})

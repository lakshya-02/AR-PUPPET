import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openCamera } from '../src/camera.js'

test('initial camera capture prefers a webcam over a phone camera', async () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const devices = [
    { kind: 'videoinput', deviceId: 'phone-1', label: 'Phone Link Camera' },
    { kind: 'videoinput', deviceId: 'webcam-1', label: 'Integrated Webcam' },
  ]
  const track = {
    label: 'Integrated Webcam',
    getSettings: () => ({ deviceId: 'webcam-1', facingMode: 'user' }),
    stop() {},
  }
  const stream = { getVideoTracks: () => [track], getTracks: () => [track] }
  let requested
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        enumerateDevices: async () => devices,
        getUserMedia: async (constraints) => {
          requested = constraints
          return stream
        },
      },
    },
  })

  try {
    await openCamera('user', null, () => true)
    assert.equal(requested.video.deviceId?.exact, 'webcam-1')
  } finally {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
    else delete globalThis.navigator
  }
})

test('initial camera capture uses an enumerated device instead of forcing front-facing mode', async () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const track = {
    label: '',
    getSettings: () => ({ deviceId: 'default-camera' }),
    stop() {},
  }
  let requested
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'default-camera', label: '' }],
        getUserMedia: async (constraints) => {
          requested = constraints
          return { getVideoTracks: () => [track], getTracks: () => [track] }
        },
      },
    },
  })

  try {
    await openCamera('user', null, () => true)
    assert.equal(requested.video.deviceId?.exact, 'default-camera')
    assert.equal(requested.video.facingMode, undefined)
  } finally {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
    else delete globalThis.navigator
  }
})

test('explicit camera selection accepts a device with a different facing direction', async () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const devices = [
    { kind: 'videoinput', deviceId: 'front-camera', label: 'Front Camera' },
    { kind: 'videoinput', deviceId: 'rear-camera', label: 'Rear Camera' },
  ]
  const track = {
    label: 'Rear Camera',
    getSettings: () => ({ deviceId: 'rear-camera', facingMode: 'environment' }),
    stop() {},
  }
  const stream = { getVideoTracks: () => [track], getTracks: () => [track] }
  let requested
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        enumerateDevices: async () => devices,
        getUserMedia: async (constraints) => {
          requested = constraints
          return stream
        },
      },
    },
  })

  try {
    const previous = { id: 'front-camera', side: 'user', devices }
    const result = await openCamera('user', previous, () => true, 'rear-camera')
    assert.equal(requested.video.deviceId?.exact, 'rear-camera')
    assert.equal(result.side, 'environment')
  } finally {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
    else delete globalThis.navigator
  }
})

test('camera selection can recover even before the previous device list has populated', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  t.after(() =>
    original ? Object.defineProperty(globalThis, 'navigator', original) : delete globalThis.navigator,
  )
  const track = {
    label: 'Front',
    getSettings: () => ({ deviceId: 'front', facingMode: 'user' }),
    stop() {},
  }
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'front', label: 'Front' }],
        getUserMedia: async () => ({ getVideoTracks: () => [track], getTracks: () => [track] }),
      },
    },
  })
  const result = await openCamera(
    'environment',
    { id: 'rear', side: 'environment' },
    () => true,
    'front',
  )
  assert.equal(result.id, 'front')
  assert.equal(result.side, 'user')
})

test('failed explicit camera selection does not silently select a different device', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  t.after(() =>
    original ? Object.defineProperty(globalThis, 'navigator', original) : delete globalThis.navigator,
  )
  const requests = []
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: async ({ video }) => {
          requests.push(video.deviceId?.exact || video.facingMode?.exact)
          throw new DOMException('busy', 'NotReadableError')
        },
      },
    },
  })
  const previous = {
    id: 'rear',
    side: 'environment',
    devices: [
      { deviceId: 'front', label: 'Front' },
      { deviceId: 'other', label: 'Other' },
    ],
  }
  await assert.rejects(
    openCamera('environment', previous, () => true, 'front'),
    /busy/,
  )
  assert.deepEqual(requests, ['front'])
})

test('portrait camera prefers requested facing direction with portrait ideals; explicit device remains exact', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  t.after(() =>
    original ? Object.defineProperty(globalThis, 'navigator', original) : delete globalThis.navigator,
  )
  const devices = [
    { kind: 'videoinput', deviceId: 'rear', label: 'Rear camera' },
    { kind: 'videoinput', deviceId: 'front', label: 'Front camera' },
  ]
  const requests = []
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        enumerateDevices: async () => devices,
        getUserMedia: async ({ video, audio }) => {
          requests.push({ video, audio })
          const id = video.deviceId?.exact || (video.facingMode?.ideal === 'user' ? 'front' : 'rear')
          const track = {
            label: id,
            getSettings: () => ({ deviceId: id, facingMode: id === 'front' ? 'user' : 'environment' }),
            stop() {},
          }
          return { getVideoTracks: () => [track], getTracks: () => [track] }
        },
      },
    },
  })
  const front = await openCamera('user', null, () => true, undefined, true)
  assert.equal(front.id, 'front')
  assert.equal(requests[0].video.facingMode.ideal, 'user')
  assert.deepEqual(
    [requests[0].video.width.ideal, requests[0].video.height.ideal, requests[0].video.aspectRatio.ideal],
    [720, 960, 0.75],
  )
  const rear = await openCamera('environment', { ...front, devices }, () => true, 'rear', true)
  assert.equal(rear.id, 'rear')
  assert.equal(requests[1].video.deviceId.exact, 'rear')
  assert.ok(requests.every((r) => r.audio === false))
})

test('initial camera may fall back to bare video when browser rejects all ideal constraints', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  t.after(() =>
    original ? Object.defineProperty(globalThis, 'navigator', original) : delete globalThis.navigator,
  )
  const track = { label: 'Front Camera', stop() {} }
  const requests = []
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        enumerateDevices: async () => [],
        async getUserMedia(options) {
          requests.push(options)
          if (options.video !== true)
            throw new DOMException('unsupported constraints', 'OverconstrainedError')
          return { getVideoTracks: () => [track], getTracks: () => [track] }
        },
      },
    },
  })
  const current = await openCamera('user', null, () => true, undefined, true)
  assert.equal(current.side, 'user')
  assert.equal(requests.at(-1).video, true)
  assert.ok(requests.every((r) => r.audio === false))
})

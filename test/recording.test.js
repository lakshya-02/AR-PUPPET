import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRecording, drawComposite } from '../src/recording.js'

test('compositor draws camera and puppet only, mirroring only the camera', () => {
  const calls = []
  const context = {
    set fillStyle(value) {
      calls.push(['fillStyle', value])
    },
    fillRect(...args) {
      calls.push(['fillRect', ...args])
    },
    save() {
      calls.push(['save'])
    },
    translate(...args) {
      calls.push(['translate', ...args])
    },
    scale(...args) {
      calls.push(['scale', ...args])
    },
    drawImage(source, ...args) {
      calls.push(['drawImage', source.name, ...args])
    },
    restore() {
      calls.push(['restore'])
    },
  }
  drawComposite(context, {
    width: 320,
    height: 180,
    video: { name: 'camera', readyState: 2, videoWidth: 640, videoHeight: 480 },
    puppet: { name: 'puppet', width: 320, height: 180 },
    mirrored: true,
  })
  assert.deepEqual(
    calls
      .filter(([name]) => ['save', 'translate', 'scale', 'drawImage', 'restore'].includes(name))
      .map(([name, source]) => [name, source]),
    [
      ['save', undefined],
      ['translate', 320],
      ['scale', -1],
      ['drawImage', 'camera'],
      ['restore', undefined],
      ['drawImage', 'puppet'],
    ],
  )
})

test('compositor leaves a clean stage background when camera frames are unavailable', () => {
  const calls = []
  const context = {
    set fillStyle(value) {
      calls.push(['fillStyle', value])
    },
    fillRect(...args) {
      calls.push(['fillRect', ...args])
    },
    drawImage(source) {
      calls.push(['drawImage', source.name])
    },
  }
  drawComposite(context, {
    width: 320,
    height: 180,
    video: { name: 'camera', readyState: 0, videoWidth: 0, videoHeight: 0 },
    puppet: { name: 'puppet', width: 320, height: 180 },
    mirrored: false,
  })
  assert.deepEqual(calls, [
    ['fillStyle', '#22242d'],
    ['fillRect', 0, 0, 320, 180],
    ['drawImage', 'puppet'],
  ])
})

function recordingFixture(t, { stopThrows = false, releaseThrows = false, setupThrows = false } = {}) {
  const context = { fillRect() {}, drawImage() {} }
  let stops = 0,
    released = 0,
    starts = 0,
    recorder
  const stream = {
    getTracks: () => [{ stop: () => stops++ }],
    addTrack() {
      if (setupThrows) throw new Error('Audio track setup failed')
    },
  }
  class Canvas {
    captureStream() {
      return stream
    }
    getContext() {
      return context
    }
  }
  class Recorder extends EventTarget {
    static isTypeSupported() {
      return true
    }
    state = 'inactive'
    mimeType = 'video/webm'
    constructor() {
      super()
      recorder = this
    }
    start() {
      this.state = 'recording'
      starts++
    }
    stop() {
      if (stopThrows) throw new DOMException('stop failed', 'InvalidStateError')
      this.state = 'inactive'
    }
    complete() {
      this.dispatchEvent(Object.assign(new Event('dataavailable'), { data: new Blob(['take']) }))
      this.dispatchEvent(new Event('stop'))
    }
  }
  const globals = {
    MediaRecorder: Recorder,
    HTMLCanvasElement: Canvas,
    document: { createElement: () => new Canvas() },
  }
  for (const [name, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
    t.after(() =>
      original ? Object.defineProperty(globalThis, name, original) : delete globalThis[name],
    )
  }
  const create = () =>
    createRecording({
      stage: { clientWidth: 320, clientHeight: 180 },
      video: { readyState: 0, videoWidth: 0, videoHeight: 0 },
      puppet: { width: 320, height: 180 },
      mirrored: () => false,
      audio: {
        stream: { getAudioTracks: () => (setupThrows ? [{}] : []) },
        release: () => {
          released++
          if (releaseThrows) throw new Error('Audio context already closed')
        },
      },
    })
  const counts = () => ({ starts, stops, released })
  if (setupThrows) return { create, counts }
  return { recording: create(), finish: () => recorder.complete(), counts }
}

test('stopping before the first rendered frame settles and releases recording resources', async (t) => {
  const { recording, counts } = recordingFixture(t)
  const started = recording.start()
  const rejected = assert.rejects(started, /before the first frame/)
  await assert.rejects(recording.stop(), /before the first frame/)
  await rejected
  recording.capture(120)
  assert.deepEqual(counts(), { starts: 0, stops: 1, released: 1 })
})

test('stopping prevents a late render from restarting the recorder', async (t) => {
  const { recording, finish, counts } = recordingFixture(t)
  const started = recording.start()
  recording.capture(100)
  const stopped = recording.stop()
  recording.capture(140)
  finish()
  assert.equal(await (await stopped).text(), 'take')
  assert.equal(await started, await stopped)
  assert.deepEqual(counts(), { starts: 1, stops: 1, released: 1 })
})

test('cancel settles an active recording and releases resources exactly once', async (t) => {
  const { recording, finish, counts } = recordingFixture(t)
  const started = recording.start()
  recording.capture(100)
  const rejected = assert.rejects(started, /cancelled/)
  recording.cancel()
  recording.cancel()
  finish()
  await rejected
  assert.deepEqual(counts(), { starts: 1, stops: 1, released: 1 })
})

test('platform stop exception settles the recording and releases capture exactly once', async (t) => {
  const { recording, counts } = recordingFixture(t, { stopThrows: true })
  const active = recording.start()
  const fail = assert.rejects(active, /stop failed/)
  recording.capture(100)
  await assert.rejects(recording.stop(), /stop failed/)
  await fail
  recording.cancel()
  recording.capture(200)
  assert.deepEqual(counts(), { starts: 1, stops: 1, released: 1 })
})

test('a valid take settles even when audio cleanup races camera shutdown', async (t) => {
  const { recording, finish, counts } = recordingFixture(t, { releaseThrows: true })
  const started = recording.start()
  recording.capture(100)
  const stopped = recording.stop()
  finish()
  assert.equal(await (await stopped).text(), 'take')
  assert.equal(await started, await stopped)
  assert.deepEqual(counts(), { starts: 1, stops: 1, released: 1 })
})

test('audio track setup failure releases the newly captured canvas and audio destination', (t) => {
  const { create, counts } = recordingFixture(t, { setupThrows: true, releaseThrows: true })
  assert.throws(create, /Audio track setup failed/)
  assert.deepEqual(counts(), { starts: 0, stops: 1, released: 1 })
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createVoiceController, parseVoiceCommand, voiceBlockReason } from '../src/voice.js'

function fixture({ availability = 'available', installResult = true } = {}) {
  let instance,
    startCount = 0,
    timer,
    timeoutMs,
    eligible = true,
    calls = [],
    commands = [],
    states = [],
    messages = []
  class Recognition {
    static async available(options) {
      calls.push(['available', options])
      return availability
    }
    static async install(options) {
      calls.push(['install', options])
      if (installResult) availability = 'available'
      return installResult
    }
    get processLocally() {
      return this.local
    }
    set processLocally(value) {
      this.local = value
    }
    start() {
      startCount++
      instance = this
    }
    abort() {
      this.aborted = true
    }
  }
  const voice = createVoiceController({
    Recognition,
    onCommand: (cmd) => commands.push(cmd),
    onStatus: (state, message) => {
      states.push(state)
      messages.push(message)
    },
    eligible: () => eligible,
    setTimer: (fn, ms) => {
      timer = fn
      timeoutMs = ms
      return 1
    },
    clearTimer: () => {},
  })
  return {
    voice,
    calls,
    commands,
    states,
    messages,
    get timeoutMs() {
      return timeoutMs
    },
    get instance() {
      return instance
    },
    get starts() {
      return startCount
    },
    timeout: () => timer(),
    block: () => {
      eligible = false
    },
  }
}
function result(text) {
  return { resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: true })] }
}
test('only exact English voice commands match', () => {
  assert.deepEqual(
    ['Wave', ' BOW! ', ' jump . ', 'Nod', 'please wave', 'jump and bow', ''].map(parseVoiceCommand),
    ['Wave', 'Bow', 'Jump', 'Nod', null, null, null],
  )
})
test('installation requires a separate action and never starts microphone', async () => {
  const f = fixture({ availability: 'downloadable' })
  await f.voice.check()
  assert.equal(f.voice.state, 'setup')
  f.voice.listen()
  assert.equal(f.starts, 0)
  await f.voice.install()
  assert.equal(f.voice.state, 'ready')
  assert.equal(f.starts, 0)
  for (const [, options] of f.calls)
    assert.deepEqual(options, { langs: ['en-US'], processLocally: true, quality: 'command' })
  f.voice.listen()
  assert.equal(f.instance.processLocally, true)
  assert.equal(f.instance.continuous, false)
  assert.equal(f.instance.interimResults, false)
  assert.equal(f.starts, 1)
  const late = f.instance.onresult
  f.instance.onresult(result('jump!'))
  late(result('bow'))
  assert.deepEqual(f.commands, ['Jump'])
  assert.equal(f.instance.aborted, true)
  f.voice.listen()
  f.timeout()
  assert.equal(f.instance.aborted, true)
  assert.equal(f.voice.state, 'ready')
})
test('cancellation and eligibility prevent late/wrong dispatch', async () => {
  const f = fixture()
  await f.voice.check()
  f.voice.listen()
  const late = f.instance.onresult
  f.voice.stop()
  late(result('wave'))
  f.block()
  f.voice.listen()
  assert.deepEqual(f.commands, [])
  assert.equal(f.starts, 1)
  assert.equal(f.instance.aborted, true)
})
test('legacy remote-only recognizer and unavailable pack cannot start', async () => {
  let starts = 0
  class Legacy {
    start() {
      starts++
    }
  }
  const voice = createVoiceController({ Recognition: Legacy, onCommand: () => {}, onStatus: () => {} })
  await voice.check()
  voice.listen()
  assert.equal(voice.state, 'unsupported')
  assert.equal(starts, 0)
  const f = fixture({ availability: 'unavailable' })
  await f.voice.check()
  f.voice.listen()
  assert.equal(f.voice.state, 'unsupported')
  assert.equal(f.starts, 0)
})
test('denied microphone and failed language pack keep manual fallback', async () => {
  const f = fixture({ availability: 'downloadable', installResult: false })
  await f.voice.check()
  await f.voice.install()
  assert.equal(f.voice.state, 'setup')
  assert.equal(f.starts, 0)
  assert.match(f.messages.at(-1), /Check your internet connection/)
  assert.match(f.messages.at(-1), /Gesture buttons still work/)
  const ready = fixture()
  await ready.voice.check()
  ready.voice.listen()
  ready.instance.onerror({ error: 'not-allowed' })
  assert.equal(ready.instance.aborted, true)
  assert.equal(ready.voice.state, 'ready')
  assert.deepEqual(ready.commands, [])
})
test('cancelled setup cannot start listening when download resolves', async () => {
  const f = fixture({ availability: 'downloadable' })
  await f.voice.check()
  const installing = f.voice.install()
  f.voice.stop()
  await installing
  assert.equal(f.voice.state, 'setup')
  assert.equal(f.starts, 0)
})

test('voice eligibility explains every blocked interaction state', () => {
  const ready = {
    hidden: false,
    graphicsReady: true,
    mode: 'Solo',
    recording: false,
    authored: false,
    hasFrame: true,
  }
  assert.equal(voiceBlockReason(ready), '')
  for (const [override, expected] of [
    [{ hidden: true }, /Return to this tab/],
    [{ graphicsReady: false }, /Graphics unavailable/],
    [{ mode: 'Music' }, /unavailable in Music/],
    [{ recording: true }, /Stop recording/],
    [{ authored: true }, /Return to Live controls/],
    [{ hasFrame: false }, /Show a calibrated hand/],
  ])
    assert.match(voiceBlockReason({ ...ready, ...override }), expected)
})

test('startup deadline is separate from seven seconds of listening', async () => {
  const f = fixture()
  await f.voice.check()
  f.voice.listen()
  assert.equal(f.timeoutMs, 12000)
  assert.match(f.messages.at(-1), /Starting local listener/)
  f.instance.onstart()
  assert.equal(f.timeoutMs, 7000)
  assert.match(f.messages.at(-1), /Listening locally/)
  f.timeout()
  assert.match(f.messages.at(-1), /No cue heard/)
  assert.equal(f.instance.aborted, true)
  f.voice.listen()
  f.timeout()
  assert.match(f.messages.at(-1), /Microphone did not start/)
})

test('voice errors identify permission, missing microphone, missing language and no speech', async () => {
  const f = fixture()
  await f.voice.check()
  for (const [error, message] of [
    ['not-allowed', /permission denied/],
    ['audio-capture', /Microphone unavailable/],
    ['language-not-supported', /Offline English is unavailable/],
    ['no-speech', /No speech detected/],
  ]) {
    f.voice.listen()
    f.instance.onerror({ error })
    assert.match(f.messages.at(-1), message)
    assert.equal(f.instance.aborted, true)
  }
  assert.equal(f.commands.length, 0)
})

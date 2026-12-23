import assert from 'node:assert/strict'
import { test } from 'node:test'
import { makePopLoop, popBeatMs, popLoopBeats, popLoopSeconds, SoloPop } from '../src/pop.js'

test('the original pop loop spans exactly sixteen beats with smooth edges and varied stereo bars', () => {
  const rate = 12000
  const [left, right] = makePopLoop(rate)
  assert.equal(left.length, rate * popLoopSeconds)
  assert.equal(right.length, left.length)
  assert.equal(popBeatMs, 600)
  assert.equal(popLoopBeats, 16)
  for (const channel of [left, right]) {
    assert.equal(channel[0], 0)
    assert.equal(channel.at(-1), 0)
    assert.ok(channel.every((v) => Number.isFinite(v) && Math.abs(v) < 0.83))
    assert.ok(channel.some((v) => Math.abs(v) > 0.2))
  }
  const width = (rate * (4 * popBeatMs)) / 1000
  const excerpts = [0, 1, 2, 3].map((bar) => left.subarray(bar * width, (bar + 1) * width))
  for (let i = 1; i < excerpts.length; i++) {
    const difference = excerpts[i].reduce((sum, sample, j) => sum + Math.abs(sample - excerpts[0][j]), 0)
    assert.ok(difference > width * 0.014)
  }
  assert.ok(left.some((v, i) => Math.abs(v - right[i]) > 0.05))
})

test('Solo Pop never unlocks audio, stays on one source, syncs start offset and releases independently', () => {
  const pop = new SoloPop()
  const calls = []
  function context() {
    return {
      state: 'suspended',
      currentTime: 1,
      createBuffer(_channels, count) {
        calls.push('render-buffer')
        const stereo = [new Float32Array(count), new Float32Array(count)]
        return { getChannelData: (i) => stereo[i] }
      },
      createGain() {
        return {
          gain: { setTargetAtTime() {} },
          connect: (destination) => calls.push(destination),
          disconnect: () => calls.push('gain-disconnect'),
        }
      },
      createBufferSource() {
        return {
          connect() {},
          start: (...args) => calls.push(args),
          stop: () => calls.push('stop'),
          disconnect: () => calls.push('source-disconnect'),
        }
      },
    }
  }
  const audio = context()
  const mix = Symbol('recordable application mix')
  assert.equal(pop.update(audio, mix, 0), false)
  assert.equal(pop.beatMs(), null)
  assert.deepEqual(calls, [])
  audio.state = 'running'
  assert.equal(pop.prepare(audio), true)
  assert.equal(pop.beatMs(), null)
  assert.deepEqual(calls, ['render-buffer'], 'prewarming never starts a live source')
  assert.equal(pop.update(audio, mix, 10200), true)
  assert.equal(pop.source.loopEnd, 9.6)
  assert.ok(Math.abs(calls[2][1] - 0.6) < 1e-9)
  assert.equal(calls[1], mix)
  audio.currentTime = 1.5
  assert.equal(pop.beatMs(), 10700)
  assert.equal(pop.update(audio, mix, 12000), true)
  assert.equal(calls.length, 3, 'frame updates cannot spawn other sources')
  pop.stop()
  pop.stop()
  assert.equal(pop.beatMs(), null)
  assert.equal(calls.filter((value) => value === 'stop').length, 1)
  assert.equal(pop.update(audio, mix, 2200), true)
  assert.equal(calls.filter((value) => value === 'render-buffer').length, 1)
  assert.deepEqual(calls.at(-1), [1.5, 2.2])
  pop.dispose()
  assert.equal(pop.buffer, null)
  assert.equal(pop.beatMs(), null)
})

test('a playback failure fails closed without resynthesizing on every render frame', () => {
  const pop = new SoloPop()
  let tries = 0
  const unsupported = {
    state: 'running',
    createBuffer() {
      tries++
      throw Error('unsupported audio format')
    },
  }
  for (let frame = 0; frame < 3; frame++) assert.equal(pop.update(unsupported, {}, frame * 16), false)
  assert.equal(tries, 1)
  assert.equal(pop.beatMs(), null)
})

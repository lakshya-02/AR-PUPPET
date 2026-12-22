import { test } from 'node:test'
import assert from 'node:assert/strict'
import { drawComposite } from '../src/recording.js'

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

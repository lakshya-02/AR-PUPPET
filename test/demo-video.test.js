import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mountDemo } from '../src/demo-video.js'

class Events {
  constructor() {
    this.listeners = new Map()
  }
  addEventListener(name, handler) {
    const handlers = this.listeners.get(name) || []
    handlers.push(handler)
    this.listeners.set(name, handlers)
  }
  fire(name, event = {}) {
    for (const handler of this.listeners.get(name) || []) handler(event)
  }
}

function fixture({ blocked = false, reduce = false, offscreen = false } = {}) {
  const video = Object.assign(new Events(), {
    paused: true,
    muted: false,
    ended: false,
    attempts: [],
    play() {
      this.attempts.push(this.muted)
      if (blocked && !this.muted) return Promise.reject(new Error('Autoplay blocked'))
      this.paused = false
      this.fire('play')
      return Promise.resolve()
    },
    pause() {
      this.paused = true
      this.fire('pause')
    },
  })
  const reduced = Object.assign(new Events(), { matches: reduce })
  const doc = Object.assign(new Events(), { hidden: false })
  const win = new Events()
  let time = 0
  Object.defineProperty(video, 'currentTime', {
    get: () => time,
    set: (value) => {
      time = value
      if (value === 0) video.ended = false
    },
  })
  let intersect
  if (offscreen)
    win.IntersectionObserver = class {
      constructor(callback) {
        intersect = callback
      }
      observe() {}
    }
  const button = Object.assign(new Events(), {
    setAttribute(name, value) {
      this[name] = value
    },
  })
  mountDemo(video, reduced, doc, win, button)
  return {
    video,
    reduced,
    doc,
    win,
    button,
    intersect: (visible) => intersect([{ isIntersecting: visible, intersectionRatio: visible ? 1 : 0 }]),
    allowSound: () => (blocked = false),
  }
}
const tick = () => new Promise((resolve) => setImmediate(resolve))

test('audible autoplay first, then muted playback if blocked, then genuine interaction enables sound', async () => {
  const { video, doc, allowSound } = fixture({ blocked: true })
  await tick()
  assert.deepEqual(video.attempts, [false, true])
  assert.equal(video.muted, true)
  assert.equal(video.paused, false)
  allowSound()
  doc.fire('click', { isTrusted: false })
  assert.equal(video.muted, true)
  doc.fire('click', { isTrusted: true })
  assert.equal(video.muted, false)
  assert.equal(video.paused, false)
  assert.equal(video.volume, 0.5)
})

test('reduced motion and hidden tabs pause, explicit keyboard play remains possible', () => {
  const { video, reduced, doc, win } = fixture({ reduce: true })
  assert.equal(video.attempts.length, 0)
  const key = (key, code) => video.fire('keydown', { key, code, preventDefault() {} })
  key(' ', 'Space')
  assert.equal(video.paused, false)
  key('m', 'KeyM')
  assert.equal(video.muted, true)
  key(' ', 'Space')
  assert.equal(video.paused, true)
  key(' ', 'Space')
  doc.hidden = true
  doc.fire('visibilitychange')
  assert.equal(video.paused, true)
  doc.hidden = false
  doc.fire('visibilitychange')
  assert.equal(video.paused, false)
  win.fire('pagehide')
  assert.equal(video.paused, true)
  win.fire('pageshow')
  assert.equal(video.paused, false)
  reduced.fire('change')
  assert.equal(video.paused, true)
})

test('one-shot demo begins in view, pauses offscreen and requires explicit replay after ending', () => {
  const { video, doc, win, button, intersect } = fixture({ offscreen: true })
  assert.equal(video.attempts.length, 0)
  intersect(true)
  assert.equal(video.paused, false)
  assert.equal(button['aria-label'], 'Pause video')
  intersect(false)
  assert.equal(video.paused, true)
  intersect(true)
  assert.equal(video.paused, false)
  video.currentTime = 10
  video.ended = true
  video.paused = true
  video.fire('ended')
  assert.equal(button['aria-label'], 'Replay video')
  const attempts = video.attempts.length
  doc.fire('click', { isTrusted: true })
  win.fire('pagehide')
  win.fire('pageshow')
  intersect(false)
  intersect(true)
  assert.equal(video.attempts.length, attempts)
  assert.equal(video.currentTime, 10)
  button.fire('click')
  assert.equal(video.currentTime, 0)
  assert.equal(video.paused, false)
  assert.equal(button['aria-label'], 'Pause video')
  button.fire('click')
  assert.equal(video.paused, true)
})

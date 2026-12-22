import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three'
import { buildActor } from '../src/puppet.js'
import { characters, cue, perform, recognize } from '../src/performance.js'
const neutral = Array.from({ length: 5 }, () => ({ x: 0, y: 1 }))
const player = () => ({
  motion: neutral.map(() => ({ x: 0.1, y: 0 })),
  frame: { x: 400, y: 400, angle: 0, scale: 90, side: 1 },
  alpha: 1,
  dynamics: { sway: 0, bob: 0, wobble: 0, nod: 0 },
  started: -Infinity,
  action: '',
  assist: 'Manual',
})
test('character changes retain five finite attachment points and dispose the old rig', () => {
  const scene = new Scene()
  for (const name in characters) {
    const actor = buildActor(scene, name)
    const ends = actor.update(player())
    assert.equal(ends.length, 5)
    assert.ok(ends.every((v) => Number.isFinite(v.length())))
    actor.dispose()
    assert.equal(scene.children.length, 0)
  }
})
test('gestures preserve hand input and assisted motion follows a shared beat', () => {
  const p = player()
  assert.equal(recognize(neutral, neutral), '')
  const bent = neutral.map((pt, i) => (i >= 3 ? { x: 0, y: 0 } : pt))
  assert.equal(recognize(bent, neutral), 'Wave')
  cue(p, 'Wave', 0)
  assert.ok(perform(p, 525))
  assert.ok(p.motion[4].y > 0)
  assert.equal(p.motion[0].x, 0.1)
  assert.equal(perform(p, 1100), false)
  const a = player(),
    b = player()
  a.assist = b.assist = 'Dance'
  for (const p of [a, b]) perform(p, 455)
  assert.deepEqual(a.motion, b.motion)
  assert.notEqual(a.motion[0].y, 0)
})

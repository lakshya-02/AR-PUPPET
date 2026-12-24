import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handFocusRegion } from '../src/hand-focus.js'
import { project } from '../src/tracking.js'

const pose = {
  x: 200,
  y: 300,
  scale: 120,
  angle: 0.15,
  side: 1,
  local: [
    { x: -0.8, y: -0.1 },
    { x: -0.3, y: 1 },
    { x: 0, y: 1.2 },
    { x: 0.3, y: 1 },
    { x: 0.6, y: 0.7 },
  ],
  palm: [
    { x: 0, y: -0.65 },
    { x: -0.4, y: 0.3 },
    { x: -0.12, y: 0.45 },
    { x: 0.12, y: 0.45 },
    { x: 0.4, y: 0.3 },
  ],
}
test('hand focus keeps all projected fingertips and palm sharp under mirrored cover crops', () => {
  for (const [width, height] of [
    [390, 844],
    [1104, 616],
    [720, 920],
  ]) {
    const normal = project(pose, 640, 480, width, height, false)
    const reflected = project(pose, 640, 480, width, height, true)
    const a = handFocusRegion(normal, width, height),
      b = handFocusRegion(reflected, width, height)
    assert.ok(a && b)
    assert.ok(Math.abs(a.x + b.x - width) < 1e-6)
    assert.ok(Math.abs(a.y - b.y) < 1e-6)
    assert.ok(Math.abs(a.rx - b.rx) < 1e-6)
    assert.ok(Math.abs(a.ry - b.ry) < 1e-6)
    for (const [projected, region] of [
      [normal, a],
      [reflected, b],
    ])
      for (const point of [...projected.markers, ...projected.palm]) {
        assert.ok(
          ((point.x - region.x) / region.rx) ** 2 + ((height - point.y - region.y) / region.ry) ** 2 < 1,
        )
      }
  }
})
test('invalid or entirely cropped-out hands cannot create a clear region', () => {
  const projected = project(pose, 640, 480, 390, 844, false)
  assert.equal(handFocusRegion({ ...projected, palm: [] }, 390, 844), null)
  assert.equal(handFocusRegion({ ...projected, markers: projected.markers.slice(0, 4) }, 390, 844), null)
  assert.equal(handFocusRegion({ ...projected, palm: [{ x: NaN, y: 0 }] }, 390, 844), null)
  const shift = (points) => points.map(({ x, y }) => ({ x: x - 10000, y }))
  assert.equal(
    handFocusRegion(
      { ...projected, palm: shift(projected.palm), markers: shift(projected.markers) },
      390,
      844,
    ),
    null,
  )
})

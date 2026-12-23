import { measure, Tracker, clamp } from './tracking.js'

// The worker receives raw camera frames. Display mirroring never changes assignments.
export function observations(hands, width, height) {
  const poses = []
  for (const { landmarks, label, score } of hands) {
    const pose = measure(landmarks, width, height)
    if (!pose) continue
    pose.hand = label === 'Left' ? 0 : 1
    pose.confidence = score
    poses.push(pose)
  }
  return poses
}

export class Hand extends Tracker {
  cost(pose, slot, now) {
    let cost = pose.hand === slot ? 0 : Math.max(0, (pose.confidence - 0.5) * 6)
    const last = this.sample
    if (!last || now - this.lastSeen > 750) return cost
    const dt = Math.min(120, now - this.lastSeen)
    const dx = pose.x - last.x - this.vx * dt,
      dy = pose.y - last.y - this.vy * dt
    cost += Math.min(4, Math.hypot(dx, dy) / last.scale)
    if (pose.side !== last.side) cost += 2
    return cost
  }

  accept(pose, now, smoothing, sampleTime = now) {
    const dt = sampleTime - this.lastSampleTime
    this.update(pose, now, smoothing, sampleTime)
    if (!this.tracking) return
    for (const axis of ['x', 'y']) {
      const key = 'v' + axis
      this[key] =
        dt > 0 && dt < 180 && this.sample
          ? 0.4 * this[key] + 0.6 * clamp((pose[axis] - this.sample[axis]) / dt, -3, 3)
          : 0
    }
    this.sample = pose
  }
}

export function assign(hands, poses, now, duo) {
  const [a, b] = hands
  const [p, q] = poses
  if (!duo) return [p, null]
  if (!p) return [null, null]
  if (!q) {
    if (p.confidence > 0.9) return p.hand === 0 ? [p, null] : [null, p]
    return a.cost(p, 0, now) <= b.cost(p, 1, now) ? [p, null] : [null, p]
  }
  return a.cost(p, 0, now) + b.cost(q, 1, now) <= a.cost(q, 0, now) + b.cost(p, 1, now) ? [p, q] : [q, p]
}

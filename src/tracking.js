export const fingers = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']
export const parts = ['Left hand', 'Left foot', 'Head', 'Right foot', 'Right hand']
export const colors = ['#ff474b', '#ff9900', '#9537ff', '#209bff', '#21c73b']
const tips = [4, 8, 12, 16, 20]
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
const mix = (a, b, t) => a + (b - a) * t
export const clamp = (n, min, max) => Math.min(max, Math.max(min, n))

export function remap(mapping, finger, part) {
  const next = [...mapping]
  next[mapping.indexOf(part)] = mapping[finger]
  next[finger] = part
  return next
}

// Work in source pixels with Y up. Reflection and object-fit: cover happen only at display time.
export function measure(landmarks, width, height) {
  if (landmarks?.length !== 21 || !landmarks.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)))
    return null
  const p = landmarks.map(({ x, y }) => ({ x: x * width, y: (1 - y) * height }))
  const wrist = p[0]
  const knuckles = [p[5], p[9], p[13], p[17]]
  const mean = (axis) => knuckles.reduce((sum, k) => sum + k[axis], 0) / 4
  const dx = mean('x') - wrist.x,
    dy = mean('y') - wrist.y
  const length = Math.hypot(dx, dy),
    breadth = distance(p[5], p[17])
  if (length < height * 0.045 || breadth < length * 0.28 || breadth > length * 2.4) return null

  const x = wrist.x + dx * 0.56,
    y = wrist.y + dy * 0.56
  const scale = (length + breadth) / 2
  const angle = Math.atan2(-dx, dy)
  const horizontal = (pt) => ((pt.x - x) * dy - (pt.y - y) * dx) / length
  const side = Math.sign(horizontal(p[17]) - horizontal(p[5]))
  if (!side || Math.abs(horizontal(p[17]) - horizontal(p[5])) < breadth * 0.4) return null
  const local = tips.map((i) => ({
    x: (side * horizontal(p[i])) / scale,
    y: ((p[i].x - x) * dx + (p[i].y - y) * dy) / length / scale,
  }))
  const open =
    tips.slice(1).every((i) => distance(p[i], wrist) > distance(p[i - 2], wrist) + scale * 0.09) &&
    distance(p[4], p[5]) > scale * 0.38
  return { x, y, scale, angle, side, local, open }
}

export function project(pose, videoWidth, videoHeight, width, height, mirror) {
  const ratio = Math.max(width / videoWidth, height / videoHeight)
  const sign = mirror ? -1 : 1
  const x = width / 2 + sign * (pose.x - videoWidth / 2) * ratio
  const y = height / 2 + (pose.y - videoHeight / 2) * ratio
  const scale = pose.scale * ratio,
    angle = sign * pose.angle,
    side = sign * pose.side
  const cos = Math.cos(angle),
    sin = Math.sin(angle)
  const markers = pose.local.map((pt) => ({
    x: x + scale * (side * pt.x * cos - pt.y * sin),
    y: y + scale * (side * pt.x * sin + pt.y * cos),
  }))
  return { x, y, scale, angle, side, markers }
}

// Upright palm keeps the compact pose; the virtual hanging strings extend
// progressively as the palm turns sideways or downward. Smoothstep avoids
// a threshold snap and remains symmetric for the two hands/mirror settings.
export function hangAmount(angle) {
  const tilt = clamp((1 - Math.cos(angle) - 0.1) / 0.8, 0, 1)
  return tilt * tilt * (3 - 2 * tilt)
}

// The hand is the control bar, not the body anchor. Keep its projected fingertips
// untouched and suspend an upright marionette beneath the lowest part of the hand.
export function hangFrame(hand, width, height, depth = hangAmount(hand.angle)) {
  // The actual lowest fingertip defines the string bar. When fingers point up,
  // cap it near the palm so the doll's head stays close to the hand, not the wrist.
  // The downward palm-to-tip estimate only stabilizes curled downward-facing fingers.
  const up = Math.max(0, Math.cos(hand.angle))
  const down = Math.max(0, -Math.cos(hand.angle))
  const support = Math.min(
    hand.y + hand.scale * (0.1 * up - 1.16 * down),
    ...hand.markers.map((tip) => tip.y),
  )
  const gap = clamp(hand.scale * 0.045, 8, 16)
  const headClearance = 3.9
  const footClearance = 3.6
  const margin = clamp(height * 0.025, 8, 16)
  const fullHeight = headClearance + footClearance
  const normalSize = Math.min(hand.scale / 4.25, width / 6.5, (height - 2 * margin) / fullHeight)
  // Raise the head slightly on upright hands; the rig clearance still prevents
  // the puppet from jumping directly onto the fingertip bar.
  const compactTop = support - gap + Math.min(16, hand.scale * 0.065) * up
  // Fit the whole body into available space instead of keeping a fixed large size
  // that crops its feet. At the bottom edge, keep a legible minimum and allow
  // the doll to move into the hand's lower area rather than disappear off-screen.
  const minimumSize = Math.min(normalSize, Math.max(10, normalSize * 0.4))
  const desiredDrop = clamp(hand.scale * 0.24, 12, 45) * clamp(depth, 0, 1)
  const extraRoom = Math.max(0, compactTop - margin - fullHeight * minimumSize)
  const headTop = compactTop - Math.min(desiredDrop, extraRoom)
  const scale = clamp((headTop - margin) / fullHeight, minimumSize, normalSize)
  const horizontalClearance = Math.min(width / 2, 2.8 * scale + 8)
  return {
    ...hand,
    x: clamp(hand.x, horizontalClearance, width - horizontalClearance),
    y: clamp(
      headTop - headClearance * scale,
      margin + footClearance * scale,
      height - margin - headClearance * scale,
    ),
    scale,
    // A suspended doll can sway with palm roll but gravity keeps it upright,
    // even when the user points their fingertips downward.
    angle: Math.sin(hand.angle) * 0.35,
  }
}

export function controls(local, neutral, mapping, sensitivity) {
  const motion = []
  local.forEach((p, i) => {
    const dx = p.x - neutral[i].x,
      dy = p.y - neutral[i].y
    const r = Math.hypot(dx, dy)
    const gain = r > 0.032 ? Math.min((r - 0.032) * sensitivity, 1.15) / r : 0
    motion[mapping[i]] = { x: dx * gain, y: dy * gain }
  })
  return motion
}

export class Tracker {
  pose = null
  neutral = null
  lastSeen = -Infinity
  stable = 0
  tracking = false
  recovering = false

  opacity(now) {
    return clamp(1 - (now - this.lastSeen - 150) / 320, 0, 1)
  }

  calibrate() {
    if (!this.tracking || !this.pose.open) return false
    this.neutral = this.pose.local
    return true
  }

  update(next, now, smoothing) {
    const prev = this.pose
    const switched = prev && next && next.side !== prev.side
    const expired = this.opacity(now) === 0
    if (!next || (switched && !expired)) {
      this.tracking = false
      this.stable = 0
      return
    }
    if (expired) {
      if (switched) this.neutral = null
      this.stable = 0
      this.recovering = false
      this.pose = next
    } else {
      if (!this.tracking || now - this.lastSeen > 150) this.recovering = true
      const dt = clamp(now - this.lastSeen, 1, 50)
      const tau = this.recovering ? 95 : 6 + smoothing * 85
      const t = 1 - Math.exp(-dt / tau)
      const delta = next.angle - prev.angle
      this.pose = {
        ...next,
        x: mix(prev.x, next.x, t),
        y: mix(prev.y, next.y, t),
        scale: mix(prev.scale, next.scale, t),
        angle: prev.angle + Math.atan2(Math.sin(delta), Math.cos(delta)) * t,
        local: next.local.map((p, i) => ({
          x: mix(prev.local[i].x, p.x, t),
          y: mix(prev.local[i].y, p.y, t),
        })),
      }
      if (distance(this.pose, next) < next.scale * 0.1) this.recovering = false
    }
    this.tracking = true
    this.lastSeen = now
    if (!this.neutral) {
      const steady = prev && next.local.every((pt, i) => distance(pt, prev.local[i]) < 0.14)
      this.stable = next.open ? (steady ? this.stable + 1 : 1) : 0
      if (this.stable >= 5) this.calibrate()
    }
  }
}

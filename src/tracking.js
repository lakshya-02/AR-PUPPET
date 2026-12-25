export const fingers = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']
export const parts = ['Left hand', 'Left foot', 'Head', 'Right foot', 'Right hand']
export const colors = ['#ff474b', '#ff9900', '#9537ff', '#209bff', '#21c73b']
const tips = [4, 8, 12, 16, 20]
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
const mix = (a, b, t) => a + (b - a) * t
export const clamp = (n, min, max) => Math.min(max, Math.max(min, n))
export const compactPortrait = (width, height) => width < 600 && height >= width * 0.85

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
  // Use the shorter sensor dimension so portrait frames do not require a
  // physically larger palm than landscape frames. The model confidence and
  // shape checks remain unchanged.
  if (length < Math.min(width, height) * 0.045 || breadth < length * 0.28 || breadth > length * 2.4)
    return null

  const x = wrist.x + dx * 0.56,
    y = wrist.y + dy * 0.56
  const scale = (length + breadth) / 2
  const angle = Math.atan2(-dx, dy)
  // MediaPipe depth is relative to the wrist and measured in source-width units.
  // Use only palm landmarks, never fingertip motion, for forward tilt.
  const palmDepth = [0, 5, 9, 13, 17].map((i) => landmarks[i].z)
  const pitch = palmDepth.every(Number.isFinite)
    ? Math.atan2((palmDepth.slice(1).reduce((sum, z) => sum + z, 0) / 4 - palmDepth[0]) * width, length)
    : null
  const horizontal = (pt) => ((pt.x - x) * dy - (pt.y - y) * dx) / length
  const side = Math.sign(horizontal(p[17]) - horizontal(p[5]))
  if (!side || Math.abs(horizontal(p[17]) - horizontal(p[5])) < breadth * 0.4) return null
  const localPoint = (i) => ({
    x: (side * horizontal(p[i])) / scale,
    y: ((p[i].x - x) * dx + (p[i].y - y) * dy) / length / scale,
  })
  const local = tips.map(localPoint)
  const palm = [0, 5, 9, 13, 17].map(localPoint)
  const open =
    tips.slice(1).every((i) => distance(p[i], wrist) > distance(p[i - 2], wrist) + scale * 0.09) &&
    distance(p[4], p[5]) > scale * 0.38
  return { x, y, scale, angle, pitch, side, local, palm, open }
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
  const point = (pt) => ({
    x: x + scale * (side * pt.x * cos - pt.y * sin),
    y: y + scale * (side * pt.x * sin + pt.y * cos),
  })
  const markers = pose.local.map(point)
  const palm = pose.palm?.map(point)
  return { x, y, scale, angle, side, markers, palm }
}

// Upright palm keeps the compact pose; the virtual hanging strings extend
// progressively as the palm turns sideways or downward. Smoothstep avoids
// a threshold snap and remains symmetric for the two hands/mirror settings.
export function hangAmount(angle) {
  const tilt = clamp((1 - Math.cos(angle) - 0.1) / 0.8, 0, 1)
  return tilt * tilt * (3 - 2 * tilt)
}

// The hand is the control bar. Upright control keeps the doll near the
// palm (wrist/palm overlap is intentional), while horizontal freefall
// clears the whole hand. Projected fingertip anchors never move.
export function hangFrame(hand, width, height, depth = hangAmount(hand.angle)) {
  const compact = compactPortrait(width, height)
  const hanging = clamp(depth, 0, 1)
  const tips = hand.markers.map((tip) => tip.y)
  const upperPalm =
    hand.palm?.length >= 5
      ? mix(hand.y, hand.palm.slice(1).reduce((sum, pt) => sum + pt.y, 0) / 4, 0.55)
      : hand.y + hand.scale * 0.15 * Math.max(0, Math.cos(hand.angle))
  // A distant or curled thumb must not determine the vertical placement
  // of the whole actor. The strings retain their exact fingertip anchors.
  const freeSupport =
    Math.min(
      ...(hand.palm || [{ y: hand.y - hand.scale * 0.58 * Math.max(0, Math.cos(hand.angle)) }]).map(
        (pt) => pt.y,
      ),
      ...tips,
    ) - (compact ? clamp(hand.scale * 0.065, 5, 14) : clamp(hand.scale * 0.075, 5, 18))
  const controlGap = compact ? clamp(hand.scale * 0.035, 6, 10) : clamp(hand.scale * 0.045, 8, 13)
  const freeGap = compact ? clamp(hand.scale * 0.045, 7, 12) : clamp(hand.scale * 0.065, 10, 18)
  const headClearance = 3.9
  const footClearance = 3.6
  const margin = clamp(height * 0.025, 8, 16)
  const fullHeight = headClearance + footClearance
  const normalSize = Math.min(hand.scale / 4.25, width / 6.5, (height - 2 * margin) / fullHeight)
  // Controlled placement should remain playable even when the wrist is
  // clipped at the bottom. Keep a useful body size, never larger than the
  // available rig scale; the player may intentionally overlap the palm.
  const controlledSize = Math.min(normalSize, (height * 0.64) / fullHeight)
  const controlledMinimum = Math.min(controlledSize * fullHeight, height * (compact ? 0.3 : 0.22))
  const controlTop = Math.min(
    height - margin,
    Math.max(upperPalm - controlGap, margin + controlledMinimum),
  )
  // Freefall keeps the previous strict hand-envelope clearance. Near the
  // bottom it first constrains the drop, then shrinks/fades if there is no room.
  const freeTop = freeSupport - freeGap
  const desiredDrop = compact ? clamp(hand.scale * 0.14, 7, 24) : clamp(hand.scale * 0.24, 12, 45)
  const extraRoom = Math.max(0, freeTop - margin - fullHeight * Math.min(normalSize, 10))
  const hangingTop = Math.min(height - margin, freeTop - Math.min(desiredDrop, extraRoom))
  const headTop = mix(controlTop, hangingTop, hanging)
  const scale = clamp((headTop - margin) / fullHeight, 0.1, mix(controlledSize, normalSize, hanging))
  const fit = compact ? clamp((scale - 1.5) / 4.5, 0, 1) : clamp((scale - 2) / 8, 0, 1)
  const horizontalClearance = Math.min(width / 2, 2.8 * scale + 8)
  return {
    ...hand,
    x: clamp(hand.x, horizontalClearance, width - horizontalClearance),
    y: margin + footClearance * scale + Math.max(0, headTop - margin - fullHeight * scale),
    scale,
    fit,
    hangDepth: hanging,
    floorY: margin,
    crouch: 0,
    // A suspended doll can sway with palm roll but gravity keeps it upright,
    // even when the user points their fingertips downward.
    angle: Math.sin(hand.angle) * 0.35,
  }
}

// Physical floor variant: lowering the hand keeps the marionette at full size
// while its feet plant on the floor and its knees/hips buckle (crouch 0..1),
// slackening the strings before any extreme bottom-bezel shrink occurs.
export function groundedHangFrame(hand, width, height, depth = hangAmount(hand.angle), floorY = null) {
  const base = hangFrame(hand, width, height, depth)
  const compact = compactPortrait(width, height)
  const hanging = clamp(depth, 0, 1)
  const margin = clamp(height * 0.025, 8, 16)
  const stageFloor = Number.isFinite(floorY) ? Math.max(margin, floorY) : margin
  const headClearance = 3.9
  const footClearance = 2.75
  const standingSpan = headClearance + 3.6
  const crouchedSpan = headClearance + 1.35
  const normalSize = Math.min(hand.scale / 4.25, width / 6.5, (height - 2 * margin) / standingSpan)
  const controlledSize = Math.min(normalSize, (height * 0.64) / standingSpan)
  const desiredScale = mix(controlledSize, normalSize, hanging)
  const headTop = base.y + headClearance * base.scale
  const available = headTop - stageFloor
  if (available <= 0 || desiredScale <= 0.1) return { ...base, floorY: stageFloor, crouch: 0 }
  // Maintain full puppet scale through the crouch travel window; only compress
  // scale if the hand itself drops below a fully crouched marionette.
  const scale = clamp(available / crouchedSpan, 0.1, desiredScale)
  const fit = compact ? clamp((scale - 1.5) / 4.5, 0, 1) : clamp((scale - 2) / 8, 0, 1)
  const standingNeed = (headClearance + footClearance) * scale
  const minNeed = crouchedSpan * scale
  const crouch =
    standingNeed > minNeed ? clamp((standingNeed - available) / (standingNeed - minNeed), 0, 1) : 0
  const y = Math.max(
    stageFloor + (footClearance - crouch * 0.95) * scale,
    headTop - headClearance * scale,
  )
  const horizontalClearance = Math.min(width / 2, 2.8 * scale + 8)
  return {
    ...base,
    x: clamp(hand.x, horizontalClearance, width - horizontalClearance),
    y,
    scale,
    fit,
    floorY: stageFloor,
    crouch,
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

// Large deliberate motion should not pay the same smoothing delay as
// subpixel detector jitter. Adapt each control independently so moving one
// finger does not amplify noise in the other four, nor change hand recovery.
function adaptiveAlpha(dt, tau, smoothing, motion, quiet, fast) {
  const amount = clamp((motion - quiet) / (fast - quiet), 0, 1)
  const response = amount * amount * (3 - 2 * amount)
  const agileTau = tau * (1 - 0.65 * (1 - smoothing * 0.6) * response)
  return 1 - Math.exp(-dt / agileTau)
}

// Keep calibration continuity for slow but consecutive inference results, not
// for an indefinitely stalled camera or missing-hand result.
const MAX_VALID_OBSERVATION_GAP = 900

export class Tracker {
  pose = null
  neutral = null
  neutralOrientation = null
  lastSeen = -Infinity
  lastSampleTime = -Infinity
  stable = 0
  tracking = false
  recovering = false
  sampleInterval = null

  get visibilityHold() {
    const interval = this.sampleInterval ?? 0
    const ordinaryHold = clamp(interval * 1.6, 150, 320)
    // Slow synchronous inference can take longer than the original fade.
    // Allow one measured observation interval plus a little jitter, bounded
    // at 900ms. Explicit absence returns immediately to the ordinary hold.
    return this.tracking && interval > 320
      ? Math.max(ordinaryHold, Math.min(MAX_VALID_OBSERVATION_GAP, interval + 80))
      : ordinaryHold
  }

  opacity(now) {
    return clamp(1 - (now - this.lastSeen - this.visibilityHold) / 320, 0, 1)
  }

  calibrate() {
    if (!this.tracking || !this.pose.open) return false
    this.neutral = this.pose.local
    this.neutralOrientation = { angle: this.pose.angle, pitch: this.pose.pitch }
    return true
  }

  update(next, now, smoothing, sampleTime = now) {
    const prev = this.pose
    const switched = prev && next && next.side !== prev.side
    const interval = now - this.lastSeen
    // Learn only consecutive valid observations, including sustained slow CPU
    // inference; a real disappearance or a long pause must not inflate it.
    const continuous =
      this.tracking &&
      next &&
      !switched &&
      interval > 0 &&
      interval <= MAX_VALID_OBSERVATION_GAP &&
      // Do not infer a slow cadence from an isolated long gap followed by a
      // large pose jump or an unfinished recovery after a missing hand.
      (interval <= 320 ||
        this.sampleInterval > 320 ||
        (!this.recovering && prev && distance(prev, next) <= Math.max(1, prev.scale) * 0.35))
    if (continuous)
      this.sampleInterval =
        this.sampleInterval === null ? interval : mix(this.sampleInterval, interval, 0.3)
    const expired = this.opacity(now) === 0
    if (!next || (switched && !expired)) {
      this.tracking = false
      this.stable = 0
      if (this.sampleInterval > 320) this.sampleInterval = null
      return
    }
    // Display opacity may expire before a slow valid inference arrives. Do
    // not restart calibration on that alone, but do reset after actual loss,
    // a changed hand or a gap beyond the bounded continuity window.
    if (!continuous) this.stable = 0
    if (expired) {
      if (switched) {
        this.neutral = null
        this.neutralOrientation = null
        this.sampleInterval = null
      }
      this.recovering = false
      this.pose = next
    } else {
      if (!this.tracking || now - this.lastSeen > this.visibilityHold) this.recovering = true
      // Use image acquisition timestamps for normal smoothing; variation
      // in inference/transfer time must not alter the amount of smoothing.
      // Presence and short recovery still use observation arrival time.
      const dt = clamp(
        this.recovering ? interval : sampleTime - this.lastSampleTime,
        1,
        this.recovering ? 50 : 100,
      )
      const tau = this.recovering ? 95 : 6 + smoothing * 85
      const resting = 1 - Math.exp(-dt / tau)
      const alpha = (motion, quiet, fast) =>
        this.recovering ? resting : adaptiveAlpha(dt, tau, smoothing, motion, quiet, fast)
      const size = Math.max(1, next.scale)
      const centerT = alpha(distance(prev, next) / size, 0.035, 0.26)
      const sizeT = alpha(Math.abs(next.scale - prev.scale) / size, 0.025, 0.2)
      const delta = Math.atan2(Math.sin(next.angle - prev.angle), Math.cos(next.angle - prev.angle))
      const rollT = alpha(Math.abs(delta), 0.035, 0.35)
      const pitchT = alpha(Math.abs((next.pitch ?? 0) - (prev.pitch ?? 0)), 0.04, 0.35)
      const point = (p, old) => {
        if (!old) return p
        const t = alpha(distance(p, old), 0.045, 0.24)
        return { x: mix(old.x, p.x, t), y: mix(old.y, p.y, t) }
      }
      this.pose = {
        ...next,
        x: mix(prev.x, next.x, centerT),
        y: mix(prev.y, next.y, centerT),
        scale: mix(prev.scale, next.scale, sizeT),
        angle: prev.angle + delta * rollT,
        pitch:
          Number.isFinite(prev.pitch) && Number.isFinite(next.pitch)
            ? mix(prev.pitch, next.pitch, pitchT)
            : next.pitch,
        local: next.local.map((p, i) => point(p, prev.local[i])),
        palm: next.palm?.map((p, i) => point(p, prev.palm?.[i])),
      }
      if (distance(this.pose, next) < next.scale * 0.1) this.recovering = false
    }
    this.tracking = true
    this.lastSeen = now
    this.lastSampleTime = sampleTime
    if (!this.neutral) {
      const steady = prev && next.local.every((pt, i) => distance(pt, prev.local[i]) < 0.14)
      this.stable = next.open ? (steady ? this.stable + 1 : 1) : 0
      if (this.stable >= 5) this.calibrate()
    }
  }
}

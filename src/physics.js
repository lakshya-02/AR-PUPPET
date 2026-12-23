import { clamp, hangAmount } from './tracking.js'

export const ranges = {
  intensity: ['Physics intensity', 0, 100],
  weight: ['Puppet weight', 40, 200],
  stiffness: ['Spring stiffness', 25, 200],
  damping: ['Damping', 15, 140],
  gravity: ['Gravity strength', 0, 200],
  elasticity: ['String elasticity', 0, 100],
  jiggle: ['Jiggle intensity', 0, 100],
}
export const presets = {
  'Classic Wooden Marionette': [64, 100, 120, 63, 105, 30, 50],
  'Natural Swing': [84, 95, 95, 48, 105, 55, 65],
  'Loose Ragdoll': [100, 160, 65, 32, 155, 90, 90],
}
const styleNames = Object.keys(presets)
// Keep historical names readable without presenting them as additional choices.
const legacyPresets = {
  'Soft and Bouncy': [95, 85, 75, 36, 75, 73, 72],
  'Realistic Puppet': [90, 123, 145, 78, 115, 28, 32],
  'Cartoon Dancer': [95, 58, 116, 38, 62, 55, 100],
  Ragdoll: presets['Loose Ragdoll'],
  'Precision Control': [18, 50, 190, 98, 20, 5, 5],
}
export function settings(name = styleNames[0]) {
  const values = presets[name] || legacyPresets[name] || presets[styleNames[0]]
  return Object.fromEntries(Object.keys(ranges).map((key, i) => [key, values[i]]))
}

export function orientationAmount(pose, neutral) {
  if (!pose || !neutral) return 0
  const radians = (n) => (n * Math.PI) / 180
  const delta = pose.angle - neutral.angle
  const roll = Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta)))
  const pitch =
    Number.isFinite(pose.pitch) && Number.isFinite(neutral.pitch)
      ? Math.max(0, Math.abs(pose.pitch) - Math.abs(neutral.pitch))
      : 0
  const normalized = Math.max(
    clamp((roll - radians(15)) / radians(75), 0, 1),
    clamp((pitch - radians(10)) / radians(45), 0, 1),
  )
  return normalized * normalized * (3 - 2 * normalized)
}

export function motionSettings(amount) {
  const t = clamp(amount, 0, 1) * 2
  const index = Math.min(1, Math.floor(t))
  const fraction = t - index
  const a = presets[styleNames[index]],
    b = presets[styleNames[index + 1]]
  return Object.fromEntries(Object.keys(ranges).map((key, i) => [key, a[i] + (b[i] - a[i]) * fraction]))
}

// Character-specific defaults layer on top of the three style anchors.
// Specialist acts keep their instrument/prop/servo control tuning while
// the shared Auto orientation still drives their hanging depth.
const characterOffsets = {
  'Street Star': {},
  Kathputli: {
    weight: 12,
    stiffness: -5,
    damping: 4,
    gravity: 6,
    elasticity: 6,
    jiggle: -6,
    intensity: 4,
  },
  'Folk Dancer': {
    weight: -12,
    stiffness: 4,
    damping: -5,
    gravity: -6,
    elasticity: 3,
    jiggle: 8,
    intensity: 4,
  },
  Guitarist: { weight: -5, stiffness: 12, damping: 7, elasticity: -8, jiggle: -7, intensity: -6 },
  Jester: { weight: -8, stiffness: 6, damping: -3, elasticity: -4, jiggle: 4 },
  Robot: {
    weight: -10,
    stiffness: 32,
    damping: 14,
    gravity: -4,
    elasticity: -18,
    jiggle: -28,
    intensity: -15,
  },
}
const specialistNames = new Set(['Guitarist', 'Jester', 'Robot'])

export function characterMotionSettings(character, amount = 0) {
  const base = motionSettings(specialistNames.has(character) ? 0 : amount)
  const offsets = characterOffsets[character] || {}
  for (const key in ranges)
    base[key] = clamp(base[key] + (offsets[key] || 0), ranges[key][1], ranges[key][2])
  return base
}

// Per-performer calibrated style. Continuous tuning avoids threshold snaps;
// a separate hysteretic label makes the visible mode stable near boundaries.
export class AutoMotionStyle {
  amount = 0
  label = styleNames[0]
  baseline = null
  last = null
  config = settings()

  update(pose, neutral, now, tracked) {
    if (!neutral) return this.config
    if (neutral !== this.baseline) {
      this.amount = 0
      this.label = styleNames[0]
      this.baseline = neutral
      this.last = now
      this.config = settings()
    }
    if (!tracked) {
      this.last = null
      return this.config
    }
    const dt = this.last === null ? 0 : clamp(now - this.last, 0, 70)
    this.last = now
    this.amount += (orientationAmount(pose, neutral) - this.amount) * (1 - Math.exp(-dt / 180))
    const index = styleNames.indexOf(this.label)
    if (index < 2 && this.amount > (index === 0 ? 0.29 : 0.79)) this.label = styleNames[index + 1]
    else if (index > 0 && this.amount < (index === 1 ? 0.21 : 0.71)) this.label = styleNames[index - 1]
    this.config = motionSettings(this.amount)
    return this.config
  }
}

const step = 1 / 120
function integrate(p, v, goal, k, drag) {
  return clamp(v + ((goal - p) * k - v * drag) * step, -10, 10)
}

export class Springs {
  points = Array.from({ length: 6 }, () => ({ x: 0, y: 0, vx: 0, vy: 0 }))
  motion = Array.from({ length: 5 }, () => ({ x: 0, y: 0 }))
  carry = 0
  moving = false
  last = null
  anchorTravel = { x: 0, y: 0, angle: 0 }
  suspensionAngle = 0
  suspensionVelocity = 0
  hangingDepth = null
  hangingVelocity = 0
  hangingTime = null
  hangingCarry = 0
  autoMotion = new AutoMotionStyle()

  // A separate bounded vertical mode extends the virtual strings with gravity-like
  // fall/settling and retracts when the hand returns upright. Each actor owns its
  // own state and uses the same fixed 120Hz timestep as the limb springs.
  hangDepth(angle, now, tracked = true) {
    // Forward tilt tunes Auto motion; only screen roll changes placement.
    const target = hangAmount(angle)
    if (this.hangingDepth === null) this.hangingDepth = target
    if (!tracked) {
      this.hangingTime = null
      this.hangingVelocity = this.hangingCarry = 0
      return this.hangingDepth
    }
    const elapsed = this.hangingTime === null ? 0 : (now - this.hangingTime) / 1000
    this.hangingTime = now
    if (elapsed < 0 || elapsed > 0.15) {
      this.hangingVelocity = this.hangingCarry = 0
      return this.hangingDepth
    }
    this.hangingCarry += clamp(elapsed, 0, 0.0667)
    while (this.hangingCarry + 1e-10 >= step) {
      this.hangingCarry = Math.max(0, this.hangingCarry - step)
      this.hangingVelocity = clamp(
        this.hangingVelocity + ((target - this.hangingDepth) * 121 - this.hangingVelocity * 18) * step,
        -5,
        5,
      )
      const next = this.hangingDepth + this.hangingVelocity * step
      this.hangingDepth = clamp(next, 0, 1)
      if (next !== this.hangingDepth) this.hangingVelocity = 0
    }
    return this.hangingDepth
  }

  resetSuspension() {
    this.frame = null
    this.anchorTravel.x = this.anchorTravel.y = this.anchorTravel.angle = 0
    this.suspensionAngle = this.suspensionVelocity = 0
  }

  advance(target, frame, now, config, tempo = 1) {
    const elapsed = this.last === null ? 1 / 60 : (now - this.last) / 1000
    this.last = now
    const { weight, stiffness, damping, elasticity, gravity, jiggle } = config
    const blend = config.intensity / 100
    const frequency = clamp(
      (29 * tempo * Math.sqrt(stiffness / weight)) / (1 + elasticity * 0.009),
      6,
      46,
    )
    const body = this.points[5]
    const down = Math.cos(frame.angle) * gravity * 0.00055
    const across = -Math.sin(frame.angle) * frame.side * gravity * 0.00065
    const sag = 0.65 + weight / stiffness
    // A slower angular mode models the hanging torso following a moving support.
    // Its restoring force and damping share the existing motion-style controls.
    const suspensionFrequency = clamp(
      (5.8 * Math.sqrt((gravity + 30) / 135) * Math.sqrt(100 / weight)) / (1 + elasticity * 0.003),
      2.5,
      9,
    )
    const suspensionDrag = 2 * suspensionFrequency * (damping / 155)
    // Integrate suspension travel over fixed simulation steps, not render frames.
    // A long gap, scale change, or reflected hand is a new anchor, not a throw.
    const dt = clamp(elapsed, 0, 0.0667)
    if (
      this.frame &&
      elapsed > 0 &&
      elapsed < 0.15 &&
      this.frame.side === frame.side &&
      Math.abs(frame.scale / this.frame.scale - 1) < 0.35
    ) {
      const dx = (frame.x - this.frame.x) / frame.scale
      const dy = (frame.y - this.frame.y) / frame.scale
      const limit = 50 * dt
      this.anchorTravel.x += clamp(
        frame.side * (dx * Math.cos(frame.angle) + dy * Math.sin(frame.angle)),
        -limit,
        limit,
      )
      this.anchorTravel.y += clamp(
        dy * Math.cos(frame.angle) - dx * Math.sin(frame.angle),
        -limit,
        limit,
      )
      const roll = frame.angle - this.frame.angle
      this.anchorTravel.angle += clamp(
        frame.side * Math.atan2(Math.sin(roll), Math.cos(roll)),
        -8 * dt,
        8 * dt,
      )
    } else this.resetSuspension()
    this.frame = { ...frame }
    this.carry += dt
    this.moving = this.carry < step
    while (this.carry + 1e-10 >= step) {
      const fraction = Math.min(1, step / this.carry)
      const dx = this.anchorTravel.x * fraction
      const dy = this.anchorTravel.y * fraction
      const roll = this.anchorTravel.angle * fraction
      this.anchorTravel.x -= dx
      this.anchorTravel.y -= dy
      this.anchorTravel.angle -= roll
      this.carry = Math.max(0, this.carry - step)
      // Split lateral response between the original local springs and the slower
      // pendulum so the same gesture does not kick the body twice at full force.
      body.vx = clamp(body.vx - dx * jiggle * 0.06, -10, 10)
      const restoring = -(suspensionFrequency ** 2) * this.suspensionAngle
      this.suspensionVelocity = clamp(
        this.suspensionVelocity +
          (restoring - suspensionDrag * this.suspensionVelocity) * step -
          dx * jiggle * 0.018 +
          roll * jiggle * 0.08,
        -3.2,
        3.2,
      )
      const nextAngle = this.suspensionAngle + this.suspensionVelocity * step
      this.suspensionAngle = clamp(nextAngle, -0.32, 0.32)
      if (nextAngle !== this.suspensionAngle) this.suspensionVelocity = 0
      if (Math.abs(this.suspensionAngle) + Math.abs(this.suspensionVelocity) > 0.003) this.moving = true
      body.vy = clamp(body.vy - dy * jiggle * 0.05, -10, 10)
      let pull = 0,
        lift = 0
      for (let i = 0; i < 6; i++) {
        const p = this.points[i]
        // A taut string responds faster than the suspended torso. Preserve the
        // slower body spring and its weight/gravity profile.
        const limbFrequency = Math.min(52, frequency * 1.18)
        const speed =
          i === 5 ? frequency * 0.52 : limbFrequency * (i === 2 ? 0.81 : i === 1 || i === 3 ? 0.9 : 1)
        const k = speed * speed,
          drag = (2 * speed * damping) / 100
        const x = i === 5 ? clamp(pull * 0.07 + across * sag, -0.35, 0.35) : target[i].x + across
        const y = i === 5 ? clamp(lift * 0.055 - down * sag, -0.45, 0.2) : target[i].y - down
        p.vx = integrate(p.x, p.vx, x, k, drag)
        p.vy = integrate(p.y, p.vy, y, k, drag)
        p.x = clamp(p.x + p.vx * step, -1.5, 1.5)
        p.y = clamp(p.y + p.vy * step, -1.5, 1.5)
        pull += p.x + p.vx * jiggle * 0.001
        lift += p.y + p.vy * jiggle * 0.001
        if (Math.abs(p.vx) + Math.abs(p.vy) + Math.abs(x - p.x) + Math.abs(y - p.y) > 0.003)
          this.moving = true
      }
    }
    for (let i = 0; i < 5; i++) {
      const p = this.points[i],
        m = this.motion[i]
      const swing = (i === 2 ? 1 : -1) * jiggle * 0.0007
      // Large rapid pulls transmit immediately through the taut string,
      // while small movements preserve the full spring and viscous settling.
      // This is error-based rather than frame-rate-based, and continuous.
      const error = Math.hypot(target[i].x - p.x, target[i].y - p.y)
      const pull = clamp((error - 0.12) / 0.42, 0, 1)
      const taut = pull * pull * (3 - 2 * pull)
      const limbBlend = blend * (1 - 0.42 * taut)
      m.x = clamp(target[i].x + limbBlend * (p.x - target[i].x) + blend * body.vx * swing, -1.3, 1.3)
      m.y = clamp(target[i].y + limbBlend * (p.y - target[i].y) + blend * body.vy * swing, -1.3, 1.3)
    }
    // The existing authored sway channel drives torso translation/tilt and keeps
    // animation snapshot format and fixed-length limb IK unchanged.
    this.sway = blend * clamp(body.x + body.vx * jiggle * 0.0007 + this.suspensionAngle, -0.38, 0.38)
    this.bob = blend * clamp(body.y, -0.25, 0.25)
    this.wobble = blend * clamp(body.vx * jiggle * 0.001, -0.24, 0.24)
    return this.motion
  }
}

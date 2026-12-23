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
  'Soft and Bouncy': [95, 85, 75, 36, 75, 73, 72],
  'Realistic Puppet': [90, 123, 145, 78, 115, 28, 32],
  'Cartoon Dancer': [95, 58, 116, 38, 62, 55, 100],
  Ragdoll: [100, 160, 65, 32, 155, 90, 90],
  'Precision Control': [18, 50, 190, 98, 20, 5, 5],
}
export function settings(name = Object.keys(presets)[0]) {
  return Object.fromEntries(Object.keys(ranges).map((key, i) => [key, presets[name][i]]))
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

  // A separate bounded vertical mode extends the virtual strings with gravity-like
  // fall/settling and retracts when the hand returns upright. Each actor owns its
  // own state and uses the same fixed 120Hz timestep as the limb springs.
  hangDepth(angle, now, tracked = true) {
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
        const speed = frequency * (i === 5 ? 0.52 : i === 2 ? 0.81 : i === 1 || i === 3 ? 0.9 : 1)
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
      m.x = clamp(target[i].x + blend * (p.x - target[i].x + body.vx * swing), -1.3, 1.3)
      m.y = clamp(target[i].y + blend * (p.y - target[i].y + body.vy * swing), -1.3, 1.3)
    }
    // The existing authored sway channel drives torso translation/tilt and keeps
    // animation snapshot format and fixed-length limb IK unchanged.
    this.sway = blend * clamp(body.x + body.vx * jiggle * 0.0007 + this.suspensionAngle, -0.38, 0.38)
    this.bob = blend * clamp(body.y, -0.25, 0.25)
    this.wobble = blend * clamp(body.vx * jiggle * 0.001, -0.24, 0.24)
    return this.motion
  }
}

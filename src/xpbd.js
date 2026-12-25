import { clamp } from './tracking.js'

const step = 1 / 120
const NODE_COUNT = 7

// 5 marionette threads, each simulated as a 7-node 3D Verlet chain in Three.js
// world coordinates (stage pixels / 100). Taut strings pull nearly straight
// with transverse pluck vibration; slack strings sag into a catenary arc.
export class VerletThreads {
  chains = Array.from({ length: 5 }, () =>
    Array.from({ length: NODE_COUNT }, () => ({
      x: 0,
      y: 0,
      z: 0,
      px: 0,
      py: 0,
      pz: 0,
    })),
  )
  plucks = [0, 0, 0, 0, 0]
  phases = [0, 0, 0, 0, 0]
  initialized = false
  lastTime = null
  carry = 0

  reset() {
    this.initialized = false
    this.lastTime = null
    this.carry = 0
    this.plucks.fill(0)
  }

  pluck(index, impulse) {
    if (index >= 0 && index < 5) {
      this.plucks[index] = clamp(this.plucks[index] + impulse, -0.35, 0.35)
    }
  }

  // anchors and attachments are arrays of 5 {x, y, z} in world units (px / 100).
  update(anchors, attachments, slack, now, config = { gravity: 105, damping: 63, elasticity: 30 }) {
    if (!anchors || !attachments || anchors.length < 5 || attachments.length < 5) return
    if (!this.initialized) {
      for (let i = 0; i < 5; i++) {
        const a = anchors[i],
          b = attachments[i]
        const chain = this.chains[i]
        for (let k = 0; k < NODE_COUNT; k++) {
          const t = k / (NODE_COUNT - 1)
          const x = a.x + (b.x - a.x) * t
          const y = a.y + (b.y - a.y) * t
          const z = (a.z || 0) + ((b.z || 0) - (a.z || 0)) * t
          chain[k].x = chain[k].px = x
          chain[k].y = chain[k].py = y
          chain[k].z = chain[k].pz = z
        }
      }
      this.initialized = true
      this.lastTime = now
      return
    }

    const elapsed = this.lastTime === null ? 1 / 60 : (now - this.lastTime) / 1000
    this.lastTime = now
    if (elapsed <= 0 || elapsed > 0.2) {
      this.initialized = false
      this.update(anchors, attachments, slack, now, config)
      return
    }

    this.carry += clamp(elapsed, 0, 0.0667)
    const drag = clamp(1 - (config.damping / 140) * 0.085, 0.88, 0.992)
    const grav = ((config.gravity ?? 105) / 105) * 9.6 * step * step
    const elastic = 1 + (config.elasticity ?? 30) * 0.0014

    while (this.carry + 1e-10 >= step) {
      this.carry = Math.max(0, this.carry - step)
      for (let i = 0; i < 5; i++) {
        const chain = this.chains[i]
        const a = anchors[i],
          b = attachments[i]
        const az = a.z || 0,
          bz = b.z || 0
        chain[0].x = chain[0].px = a.x
        chain[0].y = chain[0].py = a.y
        chain[0].z = chain[0].pz = az
        chain[NODE_COUNT - 1].x = chain[NODE_COUNT - 1].px = b.x
        chain[NODE_COUNT - 1].y = chain[NODE_COUNT - 1].py = b.y
        chain[NODE_COUNT - 1].z = chain[NODE_COUNT - 1].pz = bz

        const s = clamp(slack?.[i] ?? 0, 0, 1)
        this.phases[i] += step * (26 + (1 - s) * 18)
        this.plucks[i] *= 0.92
        const wave = this.plucks[i] * Math.sin(this.phases[i])
        const chordX = b.x - a.x,
          chordY = b.y - a.y,
          chordZ = bz - az
        const chord = Math.max(0.02, Math.hypot(chordX, chordY, chordZ))
        // Normal perpendicular to the string in the XY plane for pluck & bow.
        const nx = -chordY / chord,
          ny = chordX / chord

        for (let k = 1; k < NODE_COUNT - 1; k++) {
          const node = chain[k]
          const vx = (node.x - node.px) * drag
          const vy = (node.y - node.py) * drag
          const vz = (node.z - node.pz) * drag
          node.px = node.x
          node.py = node.y
          node.pz = node.z
          const profile = Math.sin((Math.PI * k) / (NODE_COUNT - 1))
          const bowForce = s * grav * 0.22 * profile * (i < 2 ? -1 : i > 2 ? 1 : 0.35)
          node.x += vx + (nx * wave * 0.014 + bowForce)
          node.y += vy - grav * (0.25 + 1.45 * s) + ny * wave * 0.014
          node.z += vz + s * grav * 0.18 * profile
        }

        // Unilateral / slack rest length: taut strings match chord length;
        // slack strings carry excess arc length so gravity forms a catenary.
        const restTotal = chord * (1.001 + s * 0.19 * elastic)
        const segLen = restTotal / (NODE_COUNT - 1)
        const iterations = s > 0.04 ? 5 : 4
        for (let iter = 0; iter < iterations; iter++) {
          for (let k = 0; k < NODE_COUNT - 1; k++) {
            const p1 = chain[k],
              p2 = chain[k + 1]
            const dx = p2.x - p1.x,
              dy = p2.y - p1.y,
              dz = p2.z - p1.z
            const dist = Math.hypot(dx, dy, dz)
            if (dist < 1e-7) continue
            const diff = (dist - segLen) / dist
            const w1 = k === 0 ? 0 : 0.5
            const w2 = k + 1 === NODE_COUNT - 1 ? 0 : 0.5
            const scale = w1 + w2 > 0 ? diff / (w1 + w2) : 0
            if (w1) {
              p1.x += dx * scale * w1
              p1.y += dy * scale * w1
              p1.z += dz * scale * w1
            }
            if (w2) {
              p2.x -= dx * scale * w2
              p2.y -= dy * scale * w2
              p2.z -= dz * scale * w2
            }
          }
        }
      }
    }
  }

  // Build a smooth quadratic SVG path through the 7 Verlet nodes in stage pixels.
  svgPath(index, stageHeight) {
    const chain = this.chains[index]
    if (!this.initialized || !chain) return ''
    const sx = (k) => chain[k].x * 100
    const sy = (k) => stageHeight - chain[k].y * 100
    let d = `M${sx(0).toFixed(1)},${sy(0).toFixed(1)}`
    for (let k = 1; k < NODE_COUNT - 1; k++) {
      const mx = ((sx(k) + sx(k + 1)) * 0.5).toFixed(1)
      const my = ((sy(k) + sy(k + 1)) * 0.5).toFixed(1)
      d +=
        k < NODE_COUNT - 2
          ? ` Q${sx(k).toFixed(1)},${sy(k).toFixed(1)} ${mx},${my}`
          : ` Q${sx(k).toFixed(1)},${sy(k).toFixed(1)} ${sx(NODE_COUNT - 1).toFixed(1)},${sy(NODE_COUNT - 1).toFixed(1)}`
    }
    return d
  }
}

// 120 Hz fixed-step secondary dynamics for skirts, hair locks, earrings,
// turban plume, and plucked 3D guitar strings.
export class SecondaryRig {
  // 8 radial pleat panels around the waist [0..7]
  skirtFlare = new Float32Array(8)
  skirtVel = new Float32Array(8)
  skirtTiltX = 0
  skirtTiltZ = 0
  skirtTiltVx = 0
  skirtTiltVz = 0
  skirtBounce = 0
  skirtBounceVel = 0

  // 5 Street Star hair locks, each with tip offset {x, y, z, vx, vy, vz}
  hair = Array.from({ length: 5 }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }))

  // Left/right earrings + turban plume spherical pendulums
  earrings = [
    { rx: 0, rz: 0, vx: 0, vz: 0 },
    { rx: 0, rz: 0, vx: 0, vz: 0 },
  ]
  plume = { rx: 0, rz: 0, vx: 0, vz: 0 }

  // 6 acoustic guitar strings + guitar strap micro-recoil
  guitarAmp = new Float32Array(6)
  guitarPhase = new Float32Array(6)
  guitarRecoil = 0
  guitarRecoilVel = 0

  lastTime = null
  carry = 0

  reset() {
    this.skirtFlare.fill(0)
    this.skirtVel.fill(0)
    this.skirtTiltX = this.skirtTiltZ = this.skirtTiltVx = this.skirtTiltVz = 0
    this.skirtBounce = this.skirtBounceVel = 0
    for (const h of this.hair) h.x = h.y = h.z = h.vx = h.vy = h.vz = 0
    for (const e of this.earrings) e.rx = e.rz = e.vx = e.vz = 0
    this.plume.rx = this.plume.rz = this.plume.vx = this.plume.vz = 0
    this.guitarAmp.fill(0)
    this.guitarRecoil = this.guitarRecoilVel = 0
    this.lastTime = null
    this.carry = 0
  }

  pluckString(stringIndex, velocity = 0.7) {
    const v = clamp(velocity, 0.15, 1)
    if (stringIndex === 0) {
      // Chord brush excites all 6 strings with staggered amplitudes.
      for (let i = 0; i < 6; i++) this.guitarAmp[i] = Math.max(this.guitarAmp[i], v * (0.72 + i * 0.05))
      this.guitarRecoilVel = clamp(this.guitarRecoilVel - v * 1.35, -2.4, 2.4)
    } else {
      const idx = clamp(stringIndex + 1, 0, 5)
      this.guitarAmp[idx] = Math.max(this.guitarAmp[idx], v)
      if (idx > 0) this.guitarAmp[idx - 1] = Math.max(this.guitarAmp[idx - 1], v * 0.25)
      this.guitarRecoilVel = clamp(this.guitarRecoilVel - v * 0.55, -2.4, 2.4)
    }
  }

  exciteLanding(strength) {
    const s = clamp(strength, 0, 1)
    this.skirtBounceVel = clamp(this.skirtBounceVel - s * 2.2, -3.5, 3.5)
    for (let i = 0; i < 8; i++) {
      this.skirtVel[i] = clamp(this.skirtVel[i] + s * 1.65, -3.5, 3.5)
    }
    for (const h of this.hair) h.vy = clamp(h.vy - s * 1.9, -4, 4)
  }

  exciteBrush(directionX, strength) {
    const s = clamp(strength, 0, 1)
    this.skirtTiltVz = clamp(this.skirtTiltVz + directionX * s * 2.6, -4, 4)
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4
      const sidePush = Math.max(0, -Math.sin(a) * Math.sign(directionX))
      this.skirtVel[i] = clamp(this.skirtVel[i] - sidePush * s * 1.4, -3.5, 3.5)
    }
  }

  advance(now, state) {
    const {
      bodyVx = 0,
      bodyVy = 0,
      yawVel = 0,
      pitchVel = 0,
      rollVel = 0,
      headX = 0,
      headY = 0,
      crouch = 0,
      jiggle = 50,
      legAngles = [0, 0],
    } = state
    const elapsed = this.lastTime === null ? 1 / 60 : (now - this.lastTime) / 1000
    this.lastTime = now
    if (elapsed <= 0 || elapsed > 0.2) return
    this.carry += clamp(elapsed, 0, 0.0667)
    const liveliness = 0.45 + (jiggle / 100) * 0.85

    while (this.carry + 1e-10 >= step) {
      this.carry = Math.max(0, this.carry - step)

      // 1. Centrifugal & leg-colliding 8-panel skirt
      const centrifugal = clamp(
        (yawVel * yawVel * 0.09 + rollVel * rollVel * 0.06) * liveliness,
        0,
        0.55,
      )
      const dropFlare = clamp(-bodyVy * 0.06 * liveliness + crouch * 0.16, -0.08, 0.36)
      for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4
        const sinA = Math.sin(angle),
          cosA = Math.cos(angle)
        // Front/side panels push out when left or right thigh lifts forward.
        const leftLegPush = sinA < 0.2 && cosA > -0.3 ? Math.max(0, legAngles[0]) * 0.42 : 0
        const rightLegPush = sinA > -0.2 && cosA > -0.3 ? Math.max(0, legAngles[1]) * 0.42 : 0
        const windward = clamp(
          (-bodyVx * sinA * 0.055 - pitchVel * cosA * 0.05) * liveliness,
          -0.14,
          0.24,
        )
        const target = clamp(
          centrifugal + dropFlare + Math.max(leftLegPush, rightLegPush) + windward,
          -0.08,
          0.62,
        )
        const neighbor = (this.skirtFlare[(i + 7) % 8] + this.skirtFlare[(i + 1) % 8]) * 0.5
        const force = (target - this.skirtFlare[i]) * 165 + (neighbor - this.skirtFlare[i]) * 55
        this.skirtVel[i] = clamp(this.skirtVel[i] + (force - this.skirtVel[i] * 14) * step, -4, 4)
        this.skirtFlare[i] = clamp(this.skirtFlare[i] + this.skirtVel[i] * step, -0.1, 0.68)
      }

      const targetTiltZ = clamp((-bodyVx * 0.085 - rollVel * 0.06) * liveliness, -0.38, 0.38)
      const targetTiltX = clamp((pitchVel * 0.075 + crouch * 0.12) * liveliness, -0.3, 0.3)
      this.skirtTiltVz = clamp(
        this.skirtTiltVz + ((targetTiltZ - this.skirtTiltZ) * 140 - this.skirtTiltVz * 13) * step,
        -4,
        4,
      )
      this.skirtTiltVx = clamp(
        this.skirtTiltVx + ((targetTiltX - this.skirtTiltX) * 140 - this.skirtTiltVx * 13) * step,
        -4,
        4,
      )
      this.skirtTiltZ = clamp(this.skirtTiltZ + this.skirtTiltVz * step, -0.42, 0.42)
      this.skirtTiltX = clamp(this.skirtTiltX + this.skirtTiltVx * step, -0.34, 0.34)

      this.skirtBounceVel = clamp(
        this.skirtBounceVel +
          ((-bodyVy * 0.025 - this.skirtBounce) * 190 - this.skirtBounceVel * 15) * step,
        -3.5,
        3.5,
      )
      this.skirtBounce = clamp(this.skirtBounce + this.skirtBounceVel * step, -0.14, 0.14)

      // 2. Street Star 5 Verlet-spring hair locks with phase variety & head push-out
      for (let i = 0; i < 5; i++) {
        const h = this.hair[i]
        const stiff = 155 + i * 18
        const damp = 11.5 + (i % 2) * 2
        const side = i < 3 ? -1 : i === 3 ? 1 : -1
        const gx = (-bodyVx * 0.045 - rollVel * 0.055 + yawVel * 0.04 * side) * liveliness
        const gy = (-bodyVy * 0.055 - Math.abs(rollVel) * 0.02 - headY * 0.04) * liveliness
        const gz = (-pitchVel * 0.06 + Math.abs(yawVel) * 0.03) * liveliness
        h.vx = clamp(h.vx + ((gx - h.x) * stiff - h.vx * damp) * step, -3.5, 3.5)
        h.vy = clamp(h.vy + ((gy - h.y) * stiff - h.vy * damp) * step, -3.5, 3.5)
        h.vz = clamp(h.vz + ((gz - h.z) * stiff - h.vz * damp) * step, -3.5, 3.5)
        h.x = clamp(h.x + h.vx * step, -0.28, 0.28)
        h.y = clamp(h.y + h.vy * step, -0.28, 0.28)
        h.z = clamp(h.z + h.vz * step, -0.24, 0.24)
      }

      // 3. Earrings & Kathputli turban plume spherical pendulums
      for (let i = 0; i < 2; i++) {
        const s = i === 0 ? -1 : 1
        const e = this.earrings[i]
        const targetZ = clamp(
          (-bodyVx * 0.11 - rollVel * 0.09 + s * 0.05) * liveliness + s * Math.max(0, -bodyVy) * 0.03,
          -0.55,
          0.55,
        )
        const targetX = clamp((-pitchVel * 0.1 + headY * 0.12) * liveliness, -0.45, 0.45)
        e.vz = clamp(e.vz + ((targetZ - e.rz) * 230 - e.vz * 10.5) * step, -6, 6)
        e.vx = clamp(e.vx + ((targetX - e.rx) * 230 - e.vx * 10.5) * step, -6, 6)
        e.rz = clamp(e.rz + e.vz * step, -0.6, 0.6)
        e.rx = clamp(e.rx + e.vx * step, -0.5, 0.5)
      }
      {
        const p = this.plume
        const targetZ = clamp((-bodyVx * 0.13 - rollVel * 0.12 - headX * 0.16) * liveliness, -0.5, 0.5)
        const targetX = clamp((-pitchVel * 0.12 + bodyVy * 0.04) * liveliness, -0.42, 0.42)
        p.vz = clamp(p.vz + ((targetZ - p.rz) * 175 - p.vz * 8.5) * step, -5, 5)
        p.vx = clamp(p.vx + ((targetX - p.rx) * 175 - p.vx * 8.5) * step, -5, 5)
        p.rz = clamp(p.rz + p.vz * step, -0.52, 0.52)
        p.rx = clamp(p.rx + p.vx * step, -0.44, 0.44)
      }

      // 4. Plucked 3D guitar strings & strap recoil
      for (let i = 0; i < 6; i++) {
        if (this.guitarAmp[i] > 0.001) {
          this.guitarPhase[i] += step * (175 + i * 34)
          this.guitarAmp[i] *= 0.962
        } else {
          this.guitarAmp[i] = 0
        }
      }
      this.guitarRecoilVel = clamp(
        this.guitarRecoilVel + (-this.guitarRecoil * 260 - this.guitarRecoilVel * 18) * step,
        -3,
        3,
      )
      this.guitarRecoil = clamp(this.guitarRecoil + this.guitarRecoilVel * step, -0.09, 0.09)
    }
  }

  get active() {
    if (Math.abs(this.guitarRecoil) + Math.abs(this.guitarRecoilVel) > 0.002) return true
    for (let i = 0; i < 6; i++) if (this.guitarAmp[i] > 0.004) return true
    for (let i = 0; i < 8; i++) if (Math.abs(this.skirtVel[i]) > 0.015) return true
    for (const h of this.hair) if (Math.abs(h.vx) + Math.abs(h.vy) > 0.015) return true
    for (const e of this.earrings) if (Math.abs(e.vx) + Math.abs(e.vz) > 0.02) return true
    return Math.abs(this.plume.vx) + Math.abs(this.plume.vz) > 0.02
  }
}

// Soft 2.5D capsule collision & Z-slip between Duo performers (Kathputli & Folk Dancer).
// Performers physically bump shoulders, clap hands, and brush skirts when close,
// while smoothly slipping past one another in Z-depth under strong crossover pulls.
export function resolveDuoCollision(playerA, playerB, now, state = { lastClack: -Infinity, slip: 0 }) {
  const fa = playerA?.frame,
    fb = playerB?.frame
  const da = playerA?.dynamics,
    db = playerB?.dynamics
  if (
    !fa ||
    !fb ||
    !da ||
    !db ||
    !playerA.alpha ||
    !playerB.alpha ||
    playerA.animation?.active ||
    playerB.animation?.active
  ) {
    if (da) da.duoZSlip = 0
    if (db) db.duoZSlip = 0
    return null
  }

  const avgScale = Math.max(12, (fa.scale + fb.scale) * 0.5)
  const centerAx = fa.x + da.sway * fa.scale
  const centerBx = fb.x + db.sway * fb.scale
  const centerAy = fa.y + da.bob * fa.scale
  const centerBy = fb.y + db.bob * fb.scale
  const dx = (centerBx - centerAx) / avgScale
  const dy = (centerBy - centerAy) / avgScale
  const absX = Math.abs(dx)
  const minTorsoSpan = 2.05
  const verticalOverlap = clamp(1 - Math.abs(dy) / 4.4, 0, 1)

  let impact = null
  if (absX < minTorsoSpan && verticalOverlap > 0.15) {
    const overlap = (minTorsoSpan - absX) * verticalOverlap
    // Under moderate proximity, push torsos apart softly; under deep crossover
    // (anchors dragged across each other), ramp Z-slip so performers pass smoothly.
    const anchorDx = (fb.x - fa.x) / avgScale
    const crossing = Math.abs(anchorDx) < 1.15
    const targetSlip = crossing ? clamp((1.15 - Math.abs(anchorDx)) * 0.52, 0, 0.52) : 0
    state.slip += (targetSlip - state.slip) * 0.22
    const slipAttenuation = 1 - clamp(state.slip / 0.52, 0, 0.72)
    const dir = dx >= 0 ? 1 : -1
    const push = clamp(overlap * 0.16 * slipAttenuation, 0, 0.2)

    da.duoPushX = -dir * push
    db.duoPushX = dir * push
    da.duoZSlip = -state.slip
    db.duoZSlip = state.slip

    // Transfer lateral velocity impulse & brush skirts on fresh contact
    const relVx = (da.points?.[5]?.vx || 0) - (db.points?.[5]?.vx || 0)
    const closingSpeed = relVx * dir
    if (overlap > 0.12) {
      da.secondary?.exciteBrush(-dir, clamp(overlap * 0.5, 0.1, 0.8))
      db.secondary?.exciteBrush(dir, clamp(overlap * 0.5, 0.1, 0.8))
    }
    if (closingSpeed > 0.35 && now - state.lastClack > 220) {
      state.lastClack = now
      const impulse = clamp(closingSpeed * 0.28, 0.08, 0.9)
      if (da.points?.[5] && db.points?.[5]) {
        da.points[5].vx = clamp(da.points[5].vx - dir * impulse * 1.4, -10, 10)
        db.points[5].vx = clamp(db.points[5].vx + dir * impulse * 1.4, -10, 10)
      }
      impact = { kind: 'bump', strength: clamp(closingSpeed * 0.32, 0.18, 0.95) }
    }
  } else {
    state.slip *= 0.82
    if (Math.abs(state.slip) < 0.004) state.slip = 0
    da.duoPushX = (da.duoPushX || 0) * 0.8
    db.duoPushX = (db.duoPushX || 0) * 0.8
    if (Math.abs(da.duoPushX) < 0.002) da.duoPushX = 0
    if (Math.abs(db.duoPushX) < 0.002) db.duoPushX = 0
    da.duoZSlip = -state.slip
    db.duoZSlip = state.slip
  }

  // Hand-to-hand high-five / clap proximity check using inner wrists
  if (!impact && absX < 3.4 && verticalOverlap > 0.3 && playerA.ends && playerB.ends) {
    for (const ia of [0, 4]) {
      for (const ib of [0, 4]) {
        const ea = playerA.ends[ia],
          eb = playerB.ends[ib]
        if (!ea || !eb) continue
        const hDist = Math.hypot(eb.x - ea.x, eb.y - ea.y) / avgScale
        if (hDist < 0.62 && now - state.lastClack > 240) {
          const speedA = Math.hypot(da.points[ia]?.vx || 0, da.points[ia]?.vy || 0)
          const speedB = Math.hypot(db.points[ib]?.vx || 0, db.points[ib]?.vy || 0)
          if (speedA + speedB > 1.1) {
            state.lastClack = now
            da.threads?.pluck(ia, 0.18)
            db.threads?.pluck(ib, -0.18)
            impact = { kind: 'clap', strength: clamp((speedA + speedB) * 0.24, 0.2, 0.85) }
          }
        }
      }
    }
  }

  return impact
}

import { clamp } from './tracking.js'
import { folkBeatMs } from './folk-track.js'

export const characters = {
  'Street Star': { speed: 1.18, head: 1, width: 1, loose: true },
  Kathputli: { speed: 1, head: 0.94, width: 0.91, loose: true },
  'Folk Dancer': { speed: 1.32, head: 0.91, width: 0.95, loose: true },
  Guitarist: { speed: 0.93, head: 0.97, width: 1.03 },
  Jester: { speed: 1.3, head: 1.11, width: 1.07 },
  Robot: { speed: 1.5, head: 0.91, width: 1.1 },
}

export function recognize(local, neutral) {
  const bent = (i) => neutral[i].y - local[i].y > 0.43
  if (bent(1) && bent(2) && bent(3) && bent(4)) return 'Bow'
  if (bent(4) && bent(3) && !bent(1)) return 'Wave'
  if (bent(1) && bent(2) && !bent(3)) return 'Nod'
  if (bent(4) && !bent(3)) return 'Jump'
  return ''
}

export function cue(player, name, now) {
  player.action = name
  player.started = now
}

// A greeting belongs to a new stable open-hand acquisition, not a detector frame.
export class GreetingGate {
  armed = true
  lastTracked = null
  update(now, { tracked, open, allowed }) {
    if (this.lastTracked !== null && now - this.lastTracked >= 1000) this.armed = true
    if (!tracked) return false
    this.lastTracked = now
    if (!open || !this.armed) return false
    this.armed = false
    return allowed
  }
}

// A single palm translation is ordinary puppet control. Only a deliberate
// alternating excursion on one dominant axis produces a response.
export class SoloResponseGate {
  anchor = null
  pending = null
  lastSeen = -Infinity
  lastCue = -Infinity
  update(now, pose, allowed = true) {
    if (
      !allowed ||
      !pose ||
      !pose.open ||
      !(pose.scale > 0) ||
      ![pose.x, pose.y, pose.angle].every(Number.isFinite)
    ) {
      this.anchor = this.pending = null
      this.lastSeen = -Infinity
      return ''
    }
    const point = { x: pose.x, y: pose.y, angle: pose.angle }
    if (!this.anchor || now - this.lastSeen > 400 || now < this.lastSeen) {
      this.anchor = point
      this.pending = null
    }
    this.lastSeen = now
    const dx = (pose.x - this.anchor.x) / pose.scale
    const dy = (pose.y - this.anchor.y) / pose.scale
    const roll = Math.atan2(
      Math.sin(pose.angle - this.anchor.angle),
      Math.cos(pose.angle - this.anchor.angle),
    )
    const x = Math.abs(dx),
      y = Math.abs(dy),
      r = Math.abs(roll)
    let axis = '',
      sign = 0
    if (x >= 0.28 && x > y * 1.55 && r < 0.25) {
      axis = 'x'
      sign = Math.sign(dx)
    } else if (y >= 0.28 && y > x * 1.55 && r < 0.25) {
      axis = 'y'
      sign = Math.sign(dy)
    } else if (r >= 0.25 && x < 0.2 && y < 0.2 && Math.abs(pose.angle) < 0.85) {
      axis = 'roll'
      sign = Math.sign(roll)
    }
    if (!axis) return ''
    this.anchor = point
    if (now - this.lastCue < 1250) {
      this.pending = null
      return ''
    }
    const previous = this.pending
    this.pending = { axis, sign, now }
    if (
      previous &&
      previous.axis === axis &&
      previous.sign !== sign &&
      now - previous.now >= 70 &&
      now - previous.now <= 700
    ) {
      this.pending = null
      this.lastCue = now
      return axis === 'y' ? 'Nod' : 'Shake'
    }
    return ''
  }
}

// Phone-only left-hand dance needs a stable, confident raw classification.
export class MobileDanceGate {
  since = null
  samples = 0
  lastLeft = -Infinity
  confirmed = false
  update(now, pose, eligible = true) {
    if (!eligible || !pose) {
      this.since = null
      this.samples = 0
      this.lastLeft = -Infinity
      this.confirmed = false
      return false
    }
    const left = pose.hand === 0 && pose.confidence >= 0.85
    if (!left) {
      this.since = null
      this.samples = 0
      if (now - this.lastLeft > 120) this.confirmed = false
      return this.active(now)
    }
    if (now - this.lastLeft > 350) {
      this.since = null
      this.samples = 0
      this.confirmed = false
    }
    this.lastLeft = now
    if (!this.confirmed && pose.open) {
      this.since ??= now
      this.samples++
      if (this.samples >= 3 && now - this.since >= 200) this.confirmed = true
    } else if (!this.confirmed) {
      this.since = null
      this.samples = 0
    }
    return this.active(now)
  }
  active(now) {
    return this.confirmed && now - this.lastLeft <= 300
  }
}

const jesterRelease = 0.28
const jesterRearm = 0.12
const jesterFlight = 1000
const jesterHeight = 2.05
const jesterBallOffset = { y: 0.43, z: 0.37 }
const catchBlend = 280
const catchHold = 220

export function createJesterInteraction() {
  return {
    armed: [false, false],
    since: [null, null],
    neutral: null,
    lastSeen: -Infinity,
    lastThrow: -Infinity,
    lastSide: null,
    locks: [null, null],
    balls: [
      { heldBy: -1, slot: 0, flight: null },
      { heldBy: 1, slot: 0, flight: null },
      { heldBy: -1, slot: 1, flight: null },
    ],
  }
}

export function resetJesterInput(interaction) {
  interaction.armed.fill(false)
  interaction.since.fill(null)
  interaction.neutral = null
  interaction.lastSeen = -Infinity
}

export function resetJesterInteraction(interaction) {
  Object.assign(interaction, createJesterInteraction())
}

export function jesterHands(pose) {
  const cos = Math.cos(pose.tilt),
    sin = Math.sin(pose.tilt)
  return [0, 4].map((i) => {
    const side = i === 0 ? -1 : 1
    const end = pose.limbs[i].end
    const x = end.x - pose.origin.x,
      y = end.y - pose.origin.y
    // Keep the real finger-controlled wrist ahead of the torso. Constrain
    // its planar travel to available arm length, as the live rig does.
    const shoulder = side * 0.55
    const limit = Math.sqrt(1.85 ** 2 - 1.12 ** 2)
    // Keep held props on their own side even at maximum inward movement.
    const dx = side * clamp(side * (x * cos + y * sin) - 0.55, 0.2, limit)
    const vertical = Math.sqrt(Math.max(0, limit ** 2 - dx ** 2))
    const dy = clamp(-x * sin + y * cos - 0.47, -vertical, vertical)
    return { x: shoulder + dx, y: 0.47 + dy, z: 1.12 }
  })
}

function ballPoint(hand, side, slot) {
  return {
    x: hand.x + side * [0, -0.42, 0.42][slot],
    y: hand.y + jesterBallOffset.y,
    z: hand.z + jesterBallOffset.z,
  }
}

function advanceJesterInteraction(interaction, now) {
  for (const ball of interaction.balls) {
    if (ball.flight && now - ball.flight.started >= jesterFlight) {
      ball.heldBy = ball.flight.to
      ball.slot = ball.flight.slot
      ball.flight = null
    }
  }
}

function flightPoint(flight, now) {
  const u = clamp((now - flight.started) / jesterFlight, 0, 1)
  return {
    x: flight.from.x + (flight.target.x - flight.from.x) * u,
    y: flight.from.y + (flight.target.y - flight.from.y) * u + 4 * jesterHeight * u * (1 - u),
    z: flight.from.z + (flight.target.z - flight.from.z) * u,
  }
}

function resolveHands(interaction, now, manual) {
  return manual.map((hand, i) => {
    const lock = interaction.locks[i]
    if (!lock) return hand
    const time = now - lock.catchAt
    if (time >= catchHold) return hand
    const u = time < 0 ? clamp(1 + time / catchBlend, 0, 1) : clamp(1 - time / catchHold, 0, 1)
    const blend = u * u * (3 - 2 * u)
    return {
      x: hand.x + (lock.target.x - hand.x) * blend,
      y: hand.y + (lock.target.y - hand.y) * blend,
      z: hand.z + (lock.target.z - hand.z) * blend,
    }
  })
}

export function updateJesterInteraction(interaction, now, local, neutral, mapping, hands, tracking) {
  advanceJesterInteraction(interaction, now)
  if (!tracking || !neutral || !local || !hands) {
    resetJesterInput(interaction)
    return false
  }
  if (interaction.neutral !== neutral || now - interaction.lastSeen > 250) resetJesterInput(interaction)
  interaction.neutral = neutral
  interaction.lastSeen = now
  let released = false
  const wrists = resolveHands(interaction, now, hands)
  for (const [slot, finger] of [0, 4].entries()) {
    const point = local[finger],
      base = neutral[finger]
    if (!point || !base) continue
    const displacement = Math.hypot(point.x - base.x, point.y - base.y)
    if (displacement <= jesterRearm) {
      interaction.armed[slot] = true
      interaction.since[slot] = null
    }
    if (!interaction.armed[slot]) continue
    if (displacement < jesterRelease) {
      interaction.since[slot] = null
      continue
    }
    interaction.since[slot] ??= now
    if (now - interaction.since[slot] < 60) continue
    interaction.armed[slot] = false
    interaction.since[slot] = null
    const part = mapping[finger]
    if ((part !== 0 && part !== 4) || now - interaction.lastThrow < 340) continue
    const side = part === 0 ? -1 : 1
    const ball = interaction.balls.find((candidate) => candidate.heldBy === side)
    if (!ball) continue
    const to = -side,
      destination = to === -1 ? 0 : 1
    const lock = interaction.locks[destination]
    if (lock && now < lock.catchAt + catchHold) continue
    const available = [0, 1, 2].find(
      (position) =>
        !interaction.balls.some(
          (b) =>
            (b.heldBy === to && b.slot === position) ||
            (b.flight?.to === to && b.flight.slot === position),
        ),
    )
    if (available === undefined) continue
    const targetWrist = { ...wrists[destination] }
    const flight = {
      started: now,
      from: ballPoint(wrists[side === -1 ? 0 : 1], side, ball.slot),
      to,
      slot: available,
      target: ballPoint(targetWrist, to, available),
    }
    // Predict clearance over the overlapping flight interval. An unsafe toss
    // is ignored rather than letting props pass through one another.
    const collision = interaction.balls.some((b) => {
      if (!b.flight) return false
      for (let t = now; t <= Math.min(now + jesterFlight, b.flight.started + jesterFlight); t += 12) {
        const a = flightPoint(flight, t),
          p = flightPoint(b.flight, t)
        if (Math.hypot(a.x - p.x, a.y - p.y, a.z - p.z) < 0.42) return true
      }
      return false
    })
    if (collision) continue
    interaction.locks[destination] = { target: targetWrist, catchAt: now + jesterFlight }
    interaction.lastThrow = now
    interaction.lastSide = side
    ball.flight = flight
    ball.heldBy = null
    released = true
  }
  return released
}

export function sampleJesterInteraction(interaction, now, manualHands) {
  advanceJesterInteraction(interaction, now)
  const hands = resolveHands(interaction, now, manualHands)
  const balls = interaction.balls.map((ball) =>
    ball.flight
      ? { ...flightPoint(ball.flight, now), heldBy: null }
      : { ...ballPoint(hands[ball.heldBy === -1 ? 0 : 1], ball.heldBy, ball.slot), heldBy: ball.heldBy },
  )
  return { hands, balls }
}

export function autoDanceEligible(player, context) {
  return (
    player.assist === 'Auto dance' &&
    context.duo &&
    context.tracked &&
    ['Kathputli', 'Folk Dancer'].includes(player.character) &&
    !player.animation?.active
  )
}

// One visible picking stroke per note, no second oscillation on the return.
// The note's attack is fast, and release eases back to the instrument.
export function sampleGuitarGesture(guitar, now) {
  const elapsed = now - guitar?.lastHit
  const idle = { pickX: 0, pickY: 0, pickZ: 0, fretX: 0, fretY: 0, fretZ: 0 }
  if (!(elapsed > 0 && elapsed < 165)) return idle
  const ease = (t) => t * t * (3 - 2 * t)
  const accent = clamp(guitar.velocity || 0.5, 0, 1)
  const full = guitar.lastEvent === guitar.chord
  const peak = elapsed < 50 ? ease(elapsed / 50) : 1 - ease((elapsed - 50) / 115)
  const direction = full || (guitar.hits || 0) & 1 ? -1 : 1
  const amount = peak * (0.55 + 0.45 * accent)
  return {
    pickX: 0.085 * amount,
    pickY: direction * (full ? 0.34 : 0.25) * amount,
    pickZ: -0.095 * amount,
    fretX: (full ? 0.085 : 0.045) * amount,
    fretY: 0.055 * amount,
    fretZ: -0.07 * amount,
  }
}

// A deliberate change in either palm or fingers opens a short dance response.
// A held pose, ordinary tracking lock, or a reacquired baseline cannot start it.
export class DuoMotionGate {
  anchor = null
  lastSeen = -Infinity
  until = -Infinity
  update(now, pose) {
    if (!pose || !Number.isFinite(pose.scale) || pose.scale <= 0 || pose.local?.length !== 5) {
      this.anchor = null
      this.lastSeen = this.until = -Infinity
      return false
    }
    const snapshot = () => ({
      x: pose.x,
      y: pose.y,
      angle: pose.angle,
      scale: pose.scale,
      local: pose.local.map(({ x, y }) => ({ x, y })),
    })
    if (!this.anchor || now - this.lastSeen > 450 || now < this.lastSeen) {
      this.anchor = snapshot()
      this.until = -Infinity
    } else {
      const p = this.anchor
      const travel = Math.hypot(pose.x - p.x, pose.y - p.y) / pose.scale
      const roll = Math.abs(Math.atan2(Math.sin(pose.angle - p.angle), Math.cos(pose.angle - p.angle)))
      const finger = Math.max(
        ...pose.local.map(({ x, y }, i) => Math.hypot(x - p.local[i].x, y - p.local[i].y)),
      )
      if (travel > 0.12 || roll > 0.14 || finger > 0.11) {
        this.anchor = snapshot()
        this.until = now + 650
      }
    }
    this.lastSeen = now
    return this.active(now)
  }
  active(now) {
    return now <= this.until && now - this.lastSeen <= 350
  }
}

// One monotonic visual phrase clock survives temporary silent periods.
export class FolkClock {
  origin = null
  elapsed = 0
  reset() {
    this.origin = null
    this.elapsed = 0
  }
  sample(now) {
    this.origin ??= now
    this.elapsed = Math.max(this.elapsed, now - this.origin)
    return this.elapsed
  }
}

// Eight-beat folk-inspired phrase: open arms, raised diagonal, step and
// salute, then mirror the phrase. Pose targets are in calibrated doll units,
// so the same routine works for either hand and aspect ratio.
const folkPoses = [
  {
    limbs: [
      [-0.12, 0.14],
      [-0.16, 0.22],
      [-0.11, 0],
      [0.08, 0.03],
      [0.12, 0.14],
    ],
    sway: -0.1,
    bob: 0.1,
    nod: 0,
  },
  {
    limbs: [
      [0.32, 0.53],
      [-0.1, 0.32],
      [-0.2, 0.02],
      [0.07, 0],
      [0.04, 0.12],
    ],
    sway: -0.13,
    bob: 0.1,
    nod: -0.07,
  },
  {
    limbs: [
      [0.22, 0.42],
      [0.08, 0.12],
      [0.13, 0.05],
      [0.06, 0.27],
      [-0.28, 0.44],
    ],
    sway: 0.08,
    bob: 0.14,
    nod: 0.04,
  },
  {
    limbs: [
      [0.06, 0.22],
      [0, 0.02],
      [0.09, -0.05],
      [-0.07, 0.04],
      [-0.33, 0.53],
    ],
    sway: 0.11,
    bob: 0.02,
    nod: 0.13,
  },
]
// Kathputli gets a full sixteen-count puppet-style call and response.
// Open stance, lifted wrist, inward paired sweep, answering high wrist,
// side step, salute, soft bow and finish; second half answers in reflection.
// Direct controls remain available over each pose, not a canned root orbit.
const kathputliCalls = [
  {
    limbs: [
      [-0.17, 0.18],
      [-0.14, 0.18],
      [-0.08, 0],
      [0.08, 0.02],
      [0.12, 0.14],
    ],
    sway: -0.1,
    bob: 0.08,
    nod: 0,
  },
  {
    limbs: [
      [0.38, 0.6],
      [-0.1, 0.34],
      [-0.22, 0.04],
      [0.07, 0.02],
      [0.02, 0.18],
    ],
    sway: -0.17,
    bob: 0.15,
    nod: -0.1,
  },
  {
    limbs: [
      [0.32, 0.49],
      [0.08, 0.12],
      [0.04, 0.06],
      [0.08, 0.26],
      [-0.36, 0.47],
    ],
    sway: 0.05,
    bob: 0.14,
    nod: 0.04,
  },
  {
    limbs: [
      [0.14, 0.24],
      [0, 0.04],
      [0.16, -0.02],
      [-0.08, 0.15],
      [-0.4, 0.59],
    ],
    sway: 0.15,
    bob: 0.08,
    nod: 0.15,
  },
  {
    limbs: [
      [-0.15, 0.13],
      [-0.12, 0.12],
      [-0.14, 0],
      [0.15, 0.28],
      [0.1, 0.33],
    ],
    sway: -0.08,
    bob: 0.12,
    nod: 0.03,
  },
  {
    limbs: [
      [0.38, 0.47],
      [-0.06, 0.29],
      [-0.16, 0.08],
      [0.05, 0.05],
      [-0.27, 0.41],
    ],
    sway: -0.13,
    bob: 0.13,
    nod: -0.07,
  },
  {
    limbs: [
      [0.26, 0.21],
      [0.04, 0.04],
      [0, -0.12],
      [-0.04, 0.13],
      [-0.28, 0.23],
    ],
    sway: 0.04,
    bob: -0.02,
    nod: 0.18,
  },
  {
    limbs: [
      [-0.07, 0.07],
      [-0.02, 0.02],
      [0, 0],
      [0.02, 0.02],
      [0.07, 0.07],
    ],
    sway: 0,
    bob: 0,
    nod: 0.06,
  },
]
function kathputliPose(index, reflected) {
  const p = kathputliCalls[index % 8]
  return reflectFolkPose(p, reflected !== index >= 8)
}
function reflectFolkPose(p, flip) {
  if (!flip) return p
  return {
    limbs: [...p.limbs].reverse().map(([x, y]) => [-x, y]),
    sway: -p.sway,
    bob: p.bob,
    nod: p.nod,
  }
}
function folkPose(index, reflected) {
  const p =
    index === 7
      ? {
          limbs: [
            [-0.06, 0.06],
            [0, 0],
            [0, 0],
            [0, 0],
            [0.06, 0.06],
          ],
          sway: 0,
          bob: 0,
          nod: 0.08,
        }
      : folkPoses[index % 4]
  return reflectFolkPose(p, reflected !== index >= 4)
}
// Widen the existing pose accents on a roomy stage, not the actor's anchor.
// Compact portrait or short landscape stages keep the proven smaller motion.
export function folkExpression(width = 0, height = 0) {
  const room = clamp(Math.min((width - 500) / 200, (height - 320) / 120), 0, 1)
  return room * room * (3 - 2 * room)
}
export function sampleFolkDance(beatMs, character, index = 0, side = 1, expression = 0) {
  const kathputli = character === 'Kathputli'
  const cycle = kathputli ? 16 : 8
  const step = (((beatMs / folkBeatMs) % cycle) + cycle) % cycle
  const i = Math.floor(step)
  // A smooth, slightly held pose on each musical accent.
  const withinBeat = step - i
  const u = clamp(withinBeat / (kathputli ? 0.72 : 0.68), 0, 1)
  const accent = 0.033 * Math.sin(Math.PI * clamp(withinBeat / 0.42, 0, 1)) ** 2
  const t = u * u * (3 - 2 * u)
  const reflected = (index === 1) !== side < 0
  const pick = kathputli ? kathputliPose : folkPose
  const a = pick(i, reflected)
  const b = pick((i + 1) % cycle, reflected)
  const mix = (x, y) => x + (y - x) * t
  const dancer = character === 'Folk Dancer'
  const amplitude = dancer || kathputli ? 1 : 0.86
  const space = clamp(expression, 0, 1)
  return {
    limbs: a.limbs.map(([x, y], j) => {
      const extra = j === 0 || j === 4 ? 0.22 : j === 2 ? 0.1 : 0.16
      return [
        mix(x, b.limbs[j][0]) * amplitude * (1 + extra * space),
        mix(y, b.limbs[j][1]) * amplitude * (1 + extra * space),
      ]
    }),
    sway: mix(a.sway, b.sway) * (dancer ? 1 : 0.92) * (1 + 0.12 * space),
    bob: mix(a.bob, b.bob) * (dancer ? 1 : 0.72) * (1 + 0.08 * space) + accent,
    nod: mix(a.nod, b.nod) * (dancer ? 0.7 : 1) * (1 + 0.1 * space),
  }
}

function blendFolkPose(from, to, t) {
  const mix = (a, b) => a + (b - a) * t
  return {
    limbs: from.limbs.map(([x, y], i) => [mix(x, to.limbs[i][0]), mix(y, to.limbs[i][1])]),
    sway: mix(from.sway, to.sway),
    bob: mix(from.bob, to.bob),
    nod: mix(from.nod, to.nod),
  }
}

function folkTransition(player, wanted, context, now) {
  // Only tracking loss fades the dance while keeping its last pose. Explicit
  // manual/mode/animation transitions clear it, rather than leaking an act.
  const allowed =
    context.duo &&
    ['Auto dance', 'Dance'].includes(player.assist) &&
    ['Kathputli', 'Folk Dancer'].includes(player.character) &&
    !player.animation?.active
  if (!allowed) {
    player.folkState = null
    return null
  }
  let state = player.folkState
  if (!state && !wanted) return null
  if (!state) {
    state = player.folkState = { wanted, start: now, fromGain: 0, gain: 0, pose: null, fromPose: null }
  } else if (state.wanted !== wanted) {
    state.wanted = wanted
    state.start = now
    state.fromGain = state.gain
    state.fromPose = state.pose
  }
  const elapsed = Math.max(0, now - state.start)
  const u = clamp(elapsed / (wanted ? 220 : 180), 0, 1)
  const t = u * u * (3 - 2 * u)
  state.gain = state.fromGain + ((wanted ? 1 : 0) - state.fromGain) * t
  if (wanted) {
    const target = sampleFolkDance(
      context.beatMs ?? now,
      player.character,
      player.index,
      player.frame.side,
      folkExpression(context.stageWidth, context.stageHeight),
    )
    state.pose = state.fromPose && u < 1 ? blendFolkPose(state.fromPose, target, t) : target
  }
  if (!wanted && (!state.pose || u >= 1)) {
    player.folkState = null
    return null
  }
  return state
}

// Original eight-count street-dance phrase. The model stays tethered to
// the palm; rhythmic poses only change its mapped joint targets.
const popPoses = [
  [
    [-0.08, 0.1],
    [-0.06, 0.05],
    [0, 0],
    [0.06, 0.05],
    [0.08, 0.1],
  ],
  [
    [0.32, 0.5],
    [-0.12, 0.3],
    [-0.15, 0.03],
    [0, 0],
    [-0.05, 0.18],
  ],
  [
    [0.16, 0.27],
    [-0.07, 0.04],
    [0.08, 0.06],
    [0.14, 0.28],
    [-0.34, 0.47],
  ],
  [
    [0.28, 0.36],
    [0, 0.08],
    [0, -0.04],
    [0, 0.08],
    [-0.28, 0.36],
  ],
]
export function sampleStreetDance(beatMs, side = 1, period = 600) {
  const step = (((beatMs / period) % 8) + 8) % 8
  const i = Math.floor(step),
    u = clamp((step - i) / 0.72, 0, 1),
    t = u * u * (3 - 2 * u)
  const pose = (index) => {
    const source = popPoses[index % 4]
    return index >= 4 !== side < 0 ? [...source].reverse().map(([x, y]) => [-x, y]) : source
  }
  const a = pose(i),
    b = pose((i + 1) % 8)
  const phase = (step * Math.PI) / 2
  return {
    limbs: a.map(([x, y], j) => [x + (b[j][0] - x) * t, y + (b[j][1] - y) * t]),
    sway: Math.sin(phase) * 0.13 * side,
    bob: Math.sin(phase * 2) ** 2 * 0.1,
    nod: Math.sin(phase) * 0.08,
  }
}

function streetTransition(player, wanted, context, now) {
  if (!context.phoneSolo || player.character !== 'Street Star' || player.animation?.active) {
    player.popState = null
    return null
  }
  let state = player.popState
  if (!state && !wanted) return null
  if (!state)
    state = player.popState = { wanted, start: now, fromGain: 0, gain: 0, pose: null, fromPose: null }
  else if (state.wanted !== wanted) {
    state.wanted = wanted
    state.start = now
    state.fromGain = state.gain
    state.fromPose = state.pose
  }
  const u = clamp((now - state.start) / (wanted ? 220 : 180), 0, 1),
    t = u * u * (3 - 2 * u)
  state.gain = state.fromGain + ((wanted ? 1 : 0) - state.fromGain) * t
  if (wanted) {
    const target = sampleStreetDance(context.popBeatMs ?? 0, player.frame.side, context.popPeriodMs)
    state.pose = state.fromPose && u < 1 ? blendFolkPose(state.fromPose, target, t) : target
  }
  if (!wanted && (!state.pose || u >= 1)) {
    player.popState = null
    return null
  }
  return state
}

export function perform(player, now, context = { duo: false, tracked: false, beatMs: null }) {
  const { motion: m, dynamics: d, frame, action } = player
  const elapsed = player.specialtyStarted == null ? null : Math.max(0, now - player.specialtyStarted)
  player.specialtyTime = elapsed
  const specialty = elapsed !== null && ['Jester', 'Robot'].includes(player.character)
  const autoDance = !specialty && context.motionActive === true && autoDanceEligible(player, context)
  const folkDance =
    autoDance ||
    (!specialty &&
      context.duo &&
      player.assist === 'Dance' &&
      ['Kathputli', 'Folk Dancer'].includes(player.character) &&
      !player.animation?.active)
  const folkMotion = folkTransition(player, folkDance, context, now)
  const popMotion = streetTransition(
    player,
    context.phoneSolo && context.popActive && !action,
    context,
    now,
  )
  const assist = specialty
    ? 'Manual'
    : player.assist === 'Auto dance'
      ? autoDance
        ? 'Dance'
        : 'Manual'
      : player.assist
  const danceMotion = folkMotion || popMotion
  const strength = danceMotion?.gain ?? 1
  const phase = (now * Math.PI) / 300
  const beat = Math.sin(phase)
  const bounce = Math.abs(beat)
  d.nod = 0
  if (danceMotion) {
    const folk = danceMotion.pose
    // Ease live finger influence down only during this intentional act.
    // It stays responsive without disrupting the recognizable choreography.
    for (let i = 0; i < 5; i++) {
      m[i].x = m[i].x * (1 - 0.68 * strength) + folk.limbs[i][0] * strength
      m[i].y = m[i].y * (1 - 0.68 * strength) + folk.limbs[i][1] * strength
    }
    d.sway += folk.sway * strength
    d.bob += folk.bob * strength
    d.nod = folk.nod * strength
  } else if (assist === 'Dance') {
    d.sway += beat * 0.15
    d.bob += bounce * 0.17
    d.nod = beat * 0.15
    m[0].y += 0.23 * beat
    m[4].y -= 0.23 * beat
    m[2].x += beat * 0.16
  }
  if (!danceMotion && (assist === 'Walk' || assist === 'Dance')) {
    m[1].y += 0.38 * Math.max(0, beat)
    m[3].y += 0.38 * Math.max(0, -beat)
    m[1].x += Math.cos(phase) * 0.17
    m[3].x -= Math.cos(phase) * 0.17
    if (assist === 'Walk') {
      m[0].x += Math.cos(phase) * 0.37
      m[4].x += Math.cos(phase) * 0.37
      d.bob += bounce * 0.1
    }
  }
  const t = clamp((now - player.started) / 1050, 0, 1)
  const arc = Math.sin(t * Math.PI)
  if (t >= 1) player.action = ''
  else if (action === 'Jump') {
    frame.y += frame.scale * arc * 0.87
    m[1].y += 0.29 * arc
    m[3].y += 0.19 * arc
    m[0].y += arc * 0.49
    m[4].y += arc * 0.49
  } else if (action === 'Wave') {
    const sign = player.toward || 1
    const hand = m[sign > 0 ? 4 : 0]
    hand.y += arc * 0.74
    hand.x += sign * arc * (Math.sin(6 * Math.PI * t) * 0.29 - 0.33)
    m[2].x += sign * arc * 0.22
  } else if (action === 'Bow') {
    d.nod = 0.73 * arc
    d.bob -= 0.31 * arc
    m[0].x += 0.56 * arc
    m[4].x -= 0.56 * arc
    m[2].y -= 0.34 * arc
  } else if (action === 'Nod') d.nod = 0.43 * Math.sin(4 * Math.PI * t) * arc
  else if (action === 'Shake') m[2].x += 0.57 * Math.sin(4 * Math.PI * t) * arc
  if (specialty) {
    const blend = Math.min(1, elapsed / 180)
    // Jester wrists and balls share a dedicated cascade pose in the renderer.
    if (player.character === 'Robot') {
      const servo = sampleRobot(elapsed)
      for (let i = 0; i < 5; i++) {
        m[i].x += blend * servo[i][0]
        m[i].y += blend * servo[i][1]
      }
      d.nod += blend * servo[2][0] * 0.4
    }
  }
  return specialty || !!player.action || !!danceMotion || assist !== 'Manual'
}

// The cascade runs in torso-local coordinates. One release every beat, each
// hand catches the opposite throw, carries it inward, then releases it again.
const beat = 500
const cycle = beat * 3
const flight = 1200
const dwell = cycle - flight
const handPeriod = 2 * beat
const catchX = 1.65
const tossX = 0.9
const catchY = 0.62
const tossY = 0.76
const wristZ = 1.08
const height = 2.5
const ballOffset = { y: 0.43, z: 0.37 }

function wrist(side, caught, u) {
  if (caught) {
    // Cubic Hermite carry matches the incoming/outgoing ball velocities, so
    // the hand cushions the catch, dips below the throw, then accelerates up.
    const velocityX = ((catchX + tossX) * dwell) / flight
    const velocityY = (dwell / flight) * 4 * height
    const x = hermite(catchX, tossX, velocityX, -velocityX, u)
    const y = hermite(
      catchY,
      tossY,
      ((catchY - tossY) * dwell) / flight - velocityY,
      ((catchY - tossY) * dwell) / flight + velocityY,
      u,
    )
    return { x: side * x, y, z: wristZ }
  }
  // Empty wrist returns outward smoothly while the ball is in flight.
  const v = u * u * (3 - 2 * u)
  return {
    x: side * (tossX + (catchX - tossX) * v),
    y: tossY + (catchY - tossY) * v + 0.12 * Math.sin(Math.PI * u),
    z: wristZ,
  }
}

function hermite(a, b, va, vb, u) {
  const u2 = u * u,
    u3 = u2 * u
  return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * va + (-2 * u3 + 3 * u2) * b + (u3 - u2) * vb
}

function heldBall(hand, side) {
  return { x: hand.x, y: hand.y + ballOffset.y, z: hand.z + ballOffset.z, heldBy: side }
}

// Sampling a single elapsed clock makes the cascade deterministic at any
// render rate. In flight, x is linear and y has constant downward acceleration;
// in the catch/carry interval the ball is attached to exactly one hand.
export function sampleCascade(elapsed) {
  const time = Math.max(0, elapsed)
  const hands = [-1, 1].map((side) => {
    const release = side === -1 ? 0 : beat
    const phase = (((time - release) % handPeriod) + handPeriod) % handPeriod
    const empty = handPeriod - dwell
    return phase < empty ? wrist(side, false, phase / empty) : wrist(side, true, (phase - empty) / dwell)
  })
  const balls = [0, 1, 2].map((i) => {
    const t = time + i * beat
    const turn = Math.floor(t / cycle)
    const from = (turn + i) % 2 === 0 ? -1 : 1
    const to = -from
    const phase = t % cycle
    if (phase >= flight) return heldBall(hands[to === -1 ? 0 : 1], to)
    const u = phase / flight
    return {
      x: from * (tossX - (tossX + catchX) * u),
      y: tossY + (catchY - tossY) * u + ballOffset.y + 4 * height * u * (1 - u),
      z: wristZ + ballOffset.z,
      heldBy: null,
    }
  })
  return { hands, balls }
}

// Each servo beat holds a pose, then quickly transitions to the next one.
const robotPoses = [
  [
    [0.1, 0.55],
    [0, 0.15],
    [-0.32, 0],
    [0, 0],
    [-0.3, -0.1],
  ],
  [
    [0.35, 0.12],
    [0.12, 0],
    [0.24, 0.1],
    [-0.12, 0.35],
    [-0.16, 0.55],
  ],
  [
    [0.14, -0.15],
    [0, 0.3],
    [0.32, 0],
    [0, 0.08],
    [-0.3, 0.47],
  ],
  [
    [0.3, 0.42],
    [-0.12, 0.18],
    [-0.24, -0.15],
    [0.12, 0],
    [-0.34, 0.15],
  ],
]
export function sampleRobot(elapsed) {
  const beat = 330
  const time = Math.max(0, elapsed)
  const step = Math.floor(time / beat)
  const next = robotPoses[step % robotPoses.length]
  const prev = robotPoses[(step + robotPoses.length - 1) % robotPoses.length]
  const t = Math.min(1, (time % beat) / 110)
  const eased = t * t * (3 - 2 * t)
  return next.map(([x, y], i) => [
    prev[i][0] + (x - prev[i][0]) * eased,
    prev[i][1] + (y - prev[i][1]) * eased,
  ])
}

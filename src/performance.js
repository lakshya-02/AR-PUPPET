import { clamp } from './tracking.js'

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

export function perform(player, now, context = { duo: false, tracked: false, beatMs: null }) {
  const { motion: m, dynamics: d, frame, action } = player
  const elapsed = player.specialtyStarted == null ? null : Math.max(0, now - player.specialtyStarted)
  player.specialtyTime = elapsed
  const specialty = elapsed !== null && ['Jester', 'Robot'].includes(player.character)
  const autoDance = !specialty && autoDanceEligible(player, context)
  if (autoDance) player.autoDanceStarted ??= now
  else player.autoDanceStarted = null
  const assist = specialty
    ? 'Manual'
    : player.assist === 'Auto dance'
      ? autoDance
        ? 'Dance'
        : 'Manual'
      : player.assist
  const strength = autoDance ? clamp((now - player.autoDanceStarted) / 220, 0, 1) : 1
  const phase = (now * Math.PI) / 300
  const beat = Math.sin(phase)
  const bounce = Math.abs(beat)
  d.nod = 0
  if (autoDance) {
    // Two beats for a gentle left-right circle: both actors share the audio
    // clock, facing opposite movements without orbiting away from the hand.
    const folkPhase = ((context.beatMs ?? now) * Math.PI) / 600 + (player.index || 0) * Math.PI
    const step = Math.cos(folkPhase) * strength
    const swing = Math.sin(folkPhase) * strength
    d.sway += swing * 0.12
    d.bob += Math.abs(step) * 0.1
    d.nod = swing * 0.08
    m[0].x += swing * 0.16
    m[4].x += swing * 0.16
    m[0].y += step * 0.19
    m[4].y -= step * 0.19
    m[1].y += Math.max(0, step) * 0.24
    m[3].y += Math.max(0, -step) * 0.24
    m[1].x += swing * 0.11
    m[3].x -= swing * 0.11
    m[2].x += swing * 0.09
  } else if (assist === 'Dance') {
    d.sway += beat * 0.15
    d.bob += bounce * 0.17
    d.nod = beat * 0.15
    m[0].y += 0.23 * beat
    m[4].y -= 0.23 * beat
    m[2].x += beat * 0.16
  }
  if (!autoDance && (assist === 'Walk' || assist === 'Dance')) {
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
  return specialty || !!player.action || assist !== 'Manual'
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

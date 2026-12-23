import { clamp } from './tracking.js'

export const characters = {
  'Street Star': { speed: 1, head: 1, width: 1 },
  Kathputli: { speed: 0.84, head: 0.94, width: 0.91 },
  'Folk Dancer': { speed: 1.18, head: 0.91, width: 0.95 },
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

export function perform(player, now) {
  const { motion: m, dynamics: d, frame, action } = player
  const elapsed = player.specialtyStarted == null ? null : Math.max(0, now - player.specialtyStarted)
  player.specialtyTime = elapsed
  const specialty = elapsed !== null && ['Jester', 'Robot'].includes(player.character)
  const assist = specialty ? 'Manual' : player.assist
  const phase = (now * Math.PI) / 300
  const beat = Math.sin(phase)
  const bounce = Math.abs(beat)
  d.nod = 0
  if (assist === 'Dance') {
    d.sway += beat * 0.15
    d.bob += bounce * 0.17
    d.nod = beat * 0.15
    m[0].y += 0.23 * beat
    m[4].y -= 0.23 * beat
    m[2].x += beat * 0.16
  }
  if (assist === 'Walk' || assist === 'Dance') {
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

export const animationVersion = 1
export const defaultTransition = 1000
export const maximumKeyframes = 200

// Pose files store normalized screen positions, rig-unit controls and
// radians. These generous limits allow offscreen markers, enlarged poses
// and wrapped rotations, but prevent finite JSON numbers from overflowing
// during interpolation or conversion to scene coordinates.
const positionLimit = 32
const minimumScale = 0.000001
const maximumScale = 8
const angleLimit = 64 * Math.PI
const controlLimit = 8
const secondaryLimit = 8
const maximumStageSize = 2 ** 24

/**
 * @typedef {{x: number, y: number}} Point
 * @typedef {{x: number, y: number, scale: number, angle: number, side: number, markers: Point[]}} StageFrame
 * @typedef {{sway: number, bob: number, wobble: number, nod: number}} SecondaryMotion
 * @typedef {{durationMs: number, root: {x: number, y: number, scale: number, angle: number, side: number}, markers: Point[], motion: Point[], secondary: SecondaryMotion}} Keyframe
 * @typedef {{version: number, character: string, keyframes: Keyframe[]}} Sequence
 */

/** @param {string} character */
export function createSequence(character) {
  return { version: animationVersion, character, keyframes: [] }
}

/** @param {Sequence} sequence */
export function cloneSequence(sequence) {
  return structuredClone(sequence)
}

/**
 * @param {{character: string, frame: StageFrame | null, motion: Point[], dynamics: SecondaryMotion}} player
 * @param {number} width
 * @param {number} height
 * @param {number} durationMs
 * @returns {Keyframe}
 */
export function capturePose(player, width, height, durationMs = defaultTransition) {
  if (!player.frame) throw new Error('There is no pose to capture.')
  checkStage(width, height)
  if (!Number.isInteger(durationMs) || durationMs < 250 || durationMs > 10000)
    throw new Error('Transition length must be between 250 and 10,000 ms.')
  if (player.frame.markers.length !== 5 || player.motion.length !== 5)
    throw new Error('The performer pose is incomplete.')
  const unit = Math.min(width, height)
  return parseKeyframe(
    {
      durationMs,
      root: {
        x: player.frame.x / width,
        y: player.frame.y / height,
        scale: player.frame.scale / unit,
        angle: player.frame.angle,
        side: player.frame.side,
      },
      markers: player.frame.markers.map(({ x, y }) => ({ x: x / width, y: y / height })),
      motion: player.motion.map(({ x, y }) => ({ x, y })),
      secondary: selectSecondary(player.dynamics),
    },
    0,
  )
}

/** @param {SecondaryMotion} dynamics @returns {SecondaryMotion} */
function selectSecondary({ sway = 0, bob = 0, wobble = 0, nod = 0 }) {
  return { sway, bob, wobble, nod }
}

/** @param {Sequence} sequence */
export function sequenceDuration(sequence) {
  return sequence.keyframes.slice(0, -1).reduce((total, frame) => total + frame.durationMs, 0)
}

/**
 * @param {Sequence} sequence
 * @param {number} index
 */
export function keyframeTime(sequence, index) {
  if (!Number.isInteger(index) || index < 0 || index >= sequence.keyframes.length)
    throw new Error('Keyframe index is out of range.')
  return sequence.keyframes.slice(0, index).reduce((total, frame) => total + frame.durationMs, 0)
}

/**
 * @param {Sequence} sequence
 * @param {number} timeMs
 * @param {number} width
 * @param {number} height
 * @returns {{frame: StageFrame, motion: Point[], secondary: SecondaryMotion} | null}
 */
export function sampleSequence(sequence, timeMs, width, height) {
  if (!Number.isFinite(timeMs)) throw new Error('Playback time must be finite.')
  checkStage(width, height)
  if (!sequence.keyframes.length) return null

  const total = sequenceDuration(sequence)
  let time = Math.max(0, Math.min(total, timeMs))
  let index = 0
  while (index < sequence.keyframes.length - 1 && time >= sequence.keyframes[index].durationMs) {
    time -= sequence.keyframes[index].durationMs
    index++
  }
  const from = sequence.keyframes[index]
  const to = sequence.keyframes[index + 1]
  const progress = to ? Math.max(0, Math.min(1, time / from.durationMs)) : 0
  const eased = progress * progress * (3 - 2 * progress)
  const root = to
    ? {
        x: mix(from.root.x, to.root.x, eased),
        y: mix(from.root.y, to.root.y, eased),
        scale: mix(from.root.scale, to.root.scale, eased),
        angle: from.root.angle + shortestAngle(from.root.angle, to.root.angle) * eased,
        side: progress < 1 ? from.root.side : to.root.side,
      }
    : from.root
  const markers = to ? mixPoints(from.markers, to.markers, eased) : from.markers
  const motion = to ? mixPoints(from.motion, to.motion, eased) : from.motion
  const secondary = to ? mixSecondary(from.secondary, to.secondary, eased) : from.secondary
  const unit = Math.min(width, height)
  return {
    frame: {
      x: root.x * width,
      y: root.y * height,
      scale: root.scale * unit,
      angle: root.angle,
      side: root.side,
      markers: markers.map(({ x, y }) => ({ x: x * width, y: y * height })),
    },
    motion: motion.map(({ x, y }) => ({ x, y })),
    secondary: selectSecondary(secondary),
  }
}

/**
 * @param {string} source
 * @returns {Sequence}
 */
export function parseSequence(source) {
  /** @type {unknown} */
  let value
  try {
    value = JSON.parse(source)
  } catch {
    throw new Error('Sequence file is not valid JSON.')
  }
  if (!isRecord(value) || value.version !== animationVersion)
    throw new Error('This sequence version is not supported.')
  if (typeof value.character !== 'string' || !value.character)
    throw new Error('Sequence is missing its character name.')
  if (
    !Array.isArray(value.keyframes) ||
    value.keyframes.length < 1 ||
    value.keyframes.length > maximumKeyframes
  )
    throw new Error(`Sequence must contain between 1 and ${maximumKeyframes} poses.`)
  return {
    version: animationVersion,
    character: value.character,
    keyframes: value.keyframes.map(
      /** @param {unknown} frame @param {number} index */
      (frame, index) => parseKeyframe(frame, index),
    ),
  }
}

/** @param {unknown} value @param {number} index @returns {Keyframe} */
function parseKeyframe(value, index) {
  const label = `Pose ${index + 1}`
  if (!isRecord(value) || !isRecord(value.root) || !isRecord(value.secondary))
    throw new Error(`${label} is incomplete.`)
  if (
    typeof value.durationMs !== 'number' ||
    !Number.isInteger(value.durationMs) ||
    value.durationMs < 250 ||
    value.durationMs > 10000
  )
    throw new Error(`${label} has an invalid transition length.`)
  const root = {
    x: bounded(value.root.x, `${label} root position`, positionLimit),
    y: bounded(value.root.y, `${label} root position`, positionLimit),
    scale: finite(value.root.scale, `${label} root scale`),
    angle: bounded(value.root.angle, `${label} root angle`, angleLimit),
    side: finite(value.root.side, `${label} root side`),
  }
  if (root.scale < minimumScale || root.scale > maximumScale || ![-1, 1].includes(root.side))
    throw new Error(`${label} has an invalid root transform.`)
  return {
    durationMs: value.durationMs,
    root,
    markers: parsePoints(value.markers, `${label} markers`, positionLimit),
    motion: parsePoints(value.motion, `${label} controls`, controlLimit),
    secondary: {
      sway: bounded(value.secondary.sway, `${label} secondary motion`, secondaryLimit),
      bob: bounded(value.secondary.bob, `${label} secondary motion`, secondaryLimit),
      wobble: bounded(value.secondary.wobble, `${label} secondary motion`, secondaryLimit),
      nod: bounded(value.secondary.nod, `${label} secondary motion`, secondaryLimit),
    },
  }
}

/**
 * @param {unknown} value
 * @param {string} label
 * @param {number} limit
 */
function parsePoints(value, label, limit) {
  if (!Array.isArray(value) || value.length !== 5) throw new Error(`${label} must contain five points.`)
  return value.map((point) => {
    if (!isRecord(point)) throw new Error(`${label} contains an invalid point.`)
    return {
      x: bounded(point.x, label, limit),
      y: bounded(point.y, label, limit),
    }
  })
}

/** @param {unknown} value @param {string} label */
function finite(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new Error(`${label} contains a non-finite value.`)
  return value
}

/** @param {unknown} value @param {string} label @param {number} limit */
function bounded(value, label, limit) {
  const n = finite(value, label)
  if (Math.abs(n) > limit) throw new Error(`${label} is outside the supported range.`)
  return n
}

/** @param {number} width @param {number} height */
function checkStage(width, height) {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 1 ||
    height < 1 ||
    width > maximumStageSize ||
    height > maximumStageSize
  )
    throw new Error('The stage has no usable size.')
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** @param {number} from @param {number} to @param {number} progress */
function mix(from, to, progress) {
  return from + (to - from) * progress
}

/** @param {Point[]} from @param {Point[]} to @param {number} progress */
function mixPoints(from, to, progress) {
  return from.map((point, index) => ({
    x: mix(point.x, to[index].x, progress),
    y: mix(point.y, to[index].y, progress),
  }))
}

/** @param {SecondaryMotion} from @param {SecondaryMotion} to @param {number} progress */
function mixSecondary(from, to, progress) {
  return {
    sway: mix(from.sway, to.sway, progress),
    bob: mix(from.bob, to.bob, progress),
    wobble: mix(from.wobble, to.wobble, progress),
    nod: mix(from.nod, to.nod, progress),
  }
}

/** @param {number} from @param {number} to */
function shortestAngle(from, to) {
  const turn = 2 * Math.PI
  return ((((to - from + Math.PI) % turn) + turn) % turn) - Math.PI
}

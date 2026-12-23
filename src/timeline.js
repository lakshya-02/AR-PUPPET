import {
  capturePose,
  cloneSequence,
  createSequence,
  defaultTransition,
  keyframeTime,
  maximumKeyframes,
  sampleSequence,
  sequenceDuration,
} from './animation.js'

/** @typedef {ReturnType<typeof cloneSequence>} Sequence */
/** @typedef {Parameters<typeof capturePose>[0]} PoseSource */

const historyLimit = 40

/** @param {number} duration */
function checkedDuration(duration) {
  if (!Number.isInteger(duration) || duration < 250 || duration > 10000)
    throw new Error('Transition length must be between 250 and 10,000 ms.')
  return duration
}

// A performer owns a timeline; the UI reads its state and invokes commands.
// The render loop supplies elapsed time, so this module has no DOM or browser clock dependency.
export class Timeline {
  /** @type {Sequence[]} */
  #history
  #historyIndex = 0
  #playbackStartMs = 0
  #startedAt = 0

  /** @param {string} character */
  constructor(character) {
    /** @type {Sequence} */
    this.sequence = createSequence(character)
    this.#history = [cloneSequence(this.sequence)]
    this.selectedIndex = -1
    this.defaultDurationMs = defaultTransition
    this.playheadMs = 0
    this.active = false
    this.playing = false
  }

  get canUndo() {
    return this.#historyIndex > 0
  }

  get canRedo() {
    return this.#historyIndex < this.#history.length - 1
  }

  /** @param {Sequence} next */
  #commit(next, selectedIndex = next.keyframes.length - 1) {
    this.#history = this.#history.slice(0, this.#historyIndex + 1)
    this.sequence = cloneSequence(next)
    this.#history.push(cloneSequence(next))
    if (this.#history.length > historyLimit) this.#history.shift()
    this.#historyIndex = this.#history.length - 1
    this.selectedIndex = selectedIndex
    this.playheadMs = selectedIndex >= 0 ? keyframeTime(this.sequence, selectedIndex) : 0
    this.live()
  }

  /** @param {number} index */
  #restore(index) {
    this.#historyIndex = index
    this.sequence = cloneSequence(this.#history[index])
    this.selectedIndex = Math.min(this.selectedIndex, this.sequence.keyframes.length - 1)
    this.playheadMs = this.selectedIndex >= 0 ? keyframeTime(this.sequence, this.selectedIndex) : 0
    this.live()
  }

  /** @param {PoseSource} player @param {number} width @param {number} height @param {number} duration */
  capture(player, width, height, duration) {
    if (this.sequence.keyframes.length >= maximumKeyframes)
      throw new Error(`A sequence can contain at most ${maximumKeyframes} poses.`)
    checkedDuration(duration)
    const sampled =
      this.active && this.sequence.keyframes.length
        ? sampleSequence(this.sequence, this.playheadMs, width, height)
        : null
    const pose = capturePose(
      {
        character: player.character,
        frame: sampled?.frame || player.frame,
        motion: sampled?.motion || player.motion,
        dynamics: sampled?.secondary || player.dynamics,
      },
      width,
      height,
      duration,
    )
    const next = cloneSequence(this.sequence)
    const previous = next.keyframes.at(-1)
    if (previous) previous.durationMs = duration
    next.keyframes.push(pose)
    this.defaultDurationMs = duration
    this.#commit(next)
    this.playheadMs = sequenceDuration(this.sequence)
  }

  /** @param {number} duration */
  setDuration(duration) {
    checkedDuration(duration)
    this.defaultDurationMs = duration
    if (this.selectedIndex < 0) return
    const next = cloneSequence(this.sequence)
    next.keyframes[this.selectedIndex].durationMs = duration
    const playhead = this.playheadMs
    const wasPreviewing = this.active
    this.#commit(next, this.selectedIndex)
    this.playheadMs = Math.min(playhead, sequenceDuration(this.sequence))
    this.active = wasPreviewing
  }

  /** @param {number} index */
  select(index) {
    this.playheadMs = keyframeTime(this.sequence, index)
    this.selectedIndex = index
    this.active = true
    this.playing = false
  }

  /** @param {number} timeMs */
  seek(timeMs) {
    this.playheadMs = timeMs
    this.playing = false
    this.active = this.sequence.keyframes.length > 0
  }

  /** @param {number} now */
  togglePlayback(now) {
    if (this.playing) {
      this.advance(now)
      this.playing = false
    } else if (this.sequence.keyframes.length > 1) {
      const total = sequenceDuration(this.sequence)
      if (this.playheadMs >= total) this.playheadMs = 0
      this.active = this.playing = true
      this.#playbackStartMs = this.playheadMs
      this.#startedAt = now
    }
  }

  /** @param {number} now */
  advance(now) {
    if (!this.playing) return
    const total = sequenceDuration(this.sequence)
    this.playheadMs = Math.min(total, this.#playbackStartMs + now - this.#startedAt)
    if (this.playheadMs >= total) this.playing = false
  }

  live() {
    this.active = this.playing = false
  }

  deleteSelected() {
    if (this.selectedIndex < 0) return false
    const next = cloneSequence(this.sequence)
    next.keyframes.splice(this.selectedIndex, 1)
    this.#commit(
      next,
      next.keyframes.length ? Math.min(this.selectedIndex, next.keyframes.length - 1) : -1,
    )
    return true
  }

  clear() {
    this.#commit(createSequence(this.sequence.character), -1)
  }

  undo() {
    if (!this.canUndo) return false
    this.#restore(this.#historyIndex - 1)
    return true
  }

  redo() {
    if (!this.canRedo) return false
    this.#restore(this.#historyIndex + 1)
    return true
  }

  /** @param {Sequence} sequence */
  load(sequence) {
    this.sequence = cloneSequence(sequence)
    this.#history = [cloneSequence(sequence)]
    this.#historyIndex = 0
    this.selectedIndex = 0
    this.defaultDurationMs = sequence.keyframes[0].durationMs
    this.playheadMs = 0
    this.live()
  }
}

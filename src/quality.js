// Average over consecutive frames only. Idle previews and long tab pauses don't count.
export class Quality {
  lastTime = 0
  elapsed = 0
  frames = 0
  low = false
  /** @param {number} now @param {string} mode */
  performance(now, mode) {
    const dt = now - this.lastTime
    this.lastTime = now
    if (mode !== 'Auto' || dt <= 0 || dt > 150) {
      this.frames = this.elapsed = 0
      this.low = mode === 'Performance'
    } else {
      this.frames++
      this.elapsed += dt
      if (this.elapsed >= (this.low ? 5000 : 1500)) {
        const average = this.elapsed / this.frames
        if (average > 23) this.low = true
        else if (average < 17.5) this.low = false
        this.elapsed = this.frames = 0
      }
    }
    return this.low
  }
}

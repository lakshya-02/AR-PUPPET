// CC BY 4.0 field-recording clip; attribution and exact edit in public/audio/ATTRIBUTION.txt.
export const folkLoopSeconds = 7.807
export const folkLoopBeats = 16
export const folkBeatMs = (folkLoopSeconds * 1000) / folkLoopBeats
export const folkAudioUrl = '/audio/duo-shilpgram-4-loop.wav'

// Playback is strictly local and eligibility-driven. A late decode may be
// cached, but it never starts a sound until a subsequent eligible update.
export class RecordedFolk {
  constructor(load = (url) => fetch(url)) {
    this.load = load
    this.context = null
    this.buffer = null
    this.loading = null
    this.failed = false
    this.source = null
    this.gain = null
    this.startBeat = null
    this.startTime = null
  }
  update(context, destination, beatMs) {
    if (!context || context.state !== 'running' || !destination) {
      this.stop()
      return
    }
    if (this.context !== context) {
      this.dispose()
      this.context = context
    }
    if (this.failed) return
    if (!this.buffer) {
      if (!this.loading) {
        const request = {}
        this.loading = request
        Promise.resolve()
          .then(async () => {
            if (this.context !== context || this.loading !== request) return
            const response = await this.load(folkAudioUrl)
            if (!response.ok) throw new Error('Folk audio unavailable')
            const bytes = await response.arrayBuffer()
            if (this.context !== context || this.loading !== request) return
            const buffer = await context.decodeAudioData(bytes)
            if (this.context !== context || this.loading !== request) return
            if (Math.abs(buffer.duration - folkLoopSeconds) > 0.01)
              throw new Error('Unexpected folk loop duration')
            this.buffer = buffer
          })
          .catch(() => {
            if (this.context === context && this.loading === request) this.failed = true
          })
          .finally(() => {
            if (this.loading === request) this.loading = null
          })
      }
      return
    }
    if (this.source) return
    try {
      const source = context.createBufferSource()
      const gain = context.createGain()
      this.source = source
      this.gain = gain
      source.buffer = this.buffer
      source.loop = true
      source.loopStart = 0
      source.loopEnd = Math.min(folkLoopSeconds, this.buffer.duration)
      const elapsed = Math.max(0, Number.isFinite(beatMs) ? beatMs : 0)
      const offset = (elapsed / 1000) % source.loopEnd
      source.connect(gain)
      gain.connect(destination)
      gain.gain.value = 0
      gain.gain.setTargetAtTime(1, context.currentTime, 0.009)
      source.start(context.currentTime, offset)
      this.startTime = context.currentTime
      this.startBeat = elapsed
    } catch {
      this.stop()
      this.failed = true
    }
  }
  beatMs() {
    if (!this.source || this.startBeat === null || this.context?.state !== 'running') return null
    return this.startBeat + (this.context.currentTime - this.startTime) * 1000
  }
  stop() {
    // Invalidate an in-flight decode even if eligibility rapidly returns.
    this.loading = null
    const source = this.source
    this.source = null
    this.startBeat = this.startTime = null
    try {
      source?.stop()
    } catch {}
    try {
      source?.disconnect()
    } catch {}
    try {
      this.gain?.disconnect()
    } catch {}
    this.gain = null
  }
  dispose() {
    this.stop()
    this.context = this.buffer = this.loading = null
    this.failed = false
  }
}

/** @typedef {{landmarks:{x:number,y:number,z:number}[],label:string,score:number}} Observation */
/** @typedef {{detectForVideo:(image:HTMLCanvasElement|HTMLVideoElement,time:number)=>{landmarks:{x:number,y:number,z:number}[][],handedness:{categoryName:string,score:number}[][]},setOptions:(options:{numHands:number})=>Promise<void>,close:()=>void}} Detector */

/**
 * A bounded compatibility path, independent of ImageBitmap and worker WebGL.
 * Video frames and the model remain entirely in this page.
 * @param {HTMLVideoElement} video
 * @param {()=>number} count
 * @param {()=>void} clearHands
 * @param {()=>void} ready
 * @param {(hands:Observation[],width:number,height:number,processingMs:number,sampleTime:number)=>void} result
 * @param {(reason:string)=>void} failed
 * @param {()=>Promise<Detector>} load
 * @param {(phase:string)=>void} [diagnostic]
 */
export function trackOnMain(
  video,
  count,
  clearHands,
  ready,
  result,
  failed,
  load,
  diagnostic = () => {},
) {
  let active = true,
    busy = false,
    callback = 0,
    lastRun = -Infinity
  /** @type {string | null} */
  let lastFrame = null
  let width = 0,
    height = 0,
    limit = 2
  let direct = false,
    directRetryAt = -Infinity,
    misses = 0
  /** @type {Detector | null} */
  let detector = null
  const frame = document.createElement('canvas')
  const context = frame.getContext('2d')
  let rvfc = typeof video.requestVideoFrameCallback === 'function'
  let frameWait = 0,
    firstFrameWait = 0,
    generation = 0,
    received = false,
    lastProgressAt = performance.now()
  /** @type {string | null} */
  let observedFrame = null
  /** @type {string | null} */
  let reportedSource = null
  /** @param {string} reason */
  const switchToRaf = (reason) => {
    if (!active || !rvfc) return
    clearTimeout(frameWait)
    video.cancelVideoFrameCallback(callback)
    rvfc = false
    diagnostic(reason)
    next()
  }
  const next = () => {
    if (!active) return
    const currentGeneration = ++generation
    const run = (
      /** @type {number} */ now,
      /** @type {VideoFrameCallbackMetadata | undefined} */ metadata,
    ) => {
      if (!active || currentGeneration !== generation) return
      clearTimeout(frameWait)
      return tick(now, metadata)
    }
    if (rvfc) {
      callback = video.requestVideoFrameCallback(run)
      // Some iOS WebKit media paths expose rVFC but do not dispatch it.
      // Switch once to the same bounded currentTime-based loop; never run
      // both callbacks concurrently.
      frameWait = setTimeout(() => {
        if (!active || generation !== currentGeneration) return
        switchToRaf('main: frame callback fallback')
      }, 600)
    } else callback = requestAnimationFrame((now) => run(now, undefined))
  }
  const close = () => {
    if (!active) return
    active = false
    clearTimeout(deadline)
    clearTimeout(frameWait)
    clearTimeout(firstFrameWait)
    if (callback) {
      if (rvfc) video.cancelVideoFrameCallback(callback)
      else cancelAnimationFrame(callback)
    }
    try {
      detector?.close()
    } catch {}
    detector = null
  }
  /** @param {string} reason */
  const fail = (reason) => {
    if (!active) return
    close()
    failed(reason)
  }
  diagnostic('main: loading model')
  let deadline = setTimeout(() => fail('main/model-timeout'), 50000)

  /** @param {number} _now @param {VideoFrameCallbackMetadata} [metadata] */
  async function tick(_now, metadata) {
    if (!active) return
    next()
    const now = performance.now()
    const time = metadata?.mediaTime ?? video.currentTime
    // Frame callbacks can arrive with a frozen mediaTime. Prefer the actual
    // presented-frame counter; when neither signal advances, migrate once to
    // the bounded playback-clock loop instead of silently dropping all frames.
    const frameKey =
      metadata && Number.isFinite(metadata.presentedFrames)
        ? 'presented:' + metadata.presentedFrames
        : 'time:' + time
    if (frameKey !== observedFrame) {
      observedFrame = frameKey
      lastProgressAt = now
    } else if (now - lastProgressAt >= 600 && rvfc) {
      switchToRaf('main: frame clock fallback')
      return
    } else if (received && now - lastProgressAt >= 10000) {
      fail('main/frame-stalled')
      return
    }
    // The fallback is synchronous inference on the UI thread: cap to 15
    // frames/s, never catch up, and never process the same frame twice.
    if (
      !detector ||
      !context ||
      busy ||
      now - lastRun < 1000 / 15 ||
      frameKey === lastFrame ||
      video.readyState < 2 ||
      !video.videoWidth ||
      !video.videoHeight
    )
      return
    const current = detector
    busy = true
    lastFrame = frameKey
    lastRun = now
    try {
      const numHands = count()
      if (limit !== numHands) {
        deadline = setTimeout(() => fail('main/options-timeout'), 50000)
        await current.setOptions({ numHands })
        clearTimeout(deadline)
        if (!active) return
        limit = numHands
      }
      if (width !== video.videoWidth || height !== video.videoHeight) {
        width = frame.width = video.videoWidth
        height = frame.height = video.videoHeight
        clearHands()
      }
      const sampleTime = performance.now()
      // The official API accepts either DOM video or canvas. Some iOS
      // media implementations render a visible video but fail copying it
      // to a canvas. Probe the other source only after sustained misses;
      // keep one inference per interval and retain any source that works.
      let detected
      try {
        if (!direct) context.drawImage(video, 0, 0, width, height)
        detected = current.detectForVideo(direct ? video : frame, sampleTime)
      } catch (error) {
        if (direct) {
          direct = false
          reportedSource = null
          directRetryAt = now + 2000
          misses = 0
          diagnostic('main: canvas input (direct retry pending)')
          return
        }
        if (now < directRetryAt) throw error
        direct = true
        reportedSource = null
        misses = 0
        diagnostic('main: direct video fallback')
        return
      }
      if (!active || count() !== numHands) return
      const hands = detected.landmarks.map((landmarks, i) => {
        const { categoryName: label, score } = detected.handedness[i][0]
        return { landmarks, label, score }
      })
      if (!received) {
        received = true
        clearTimeout(firstFrameWait)
      }
      const source = (direct ? 'video' : 'canvas') + (rvfc ? '/rVFC' : '/RAF')
      if (reportedSource !== source) {
        reportedSource = source
        diagnostic('main: inference running (' + source + ')')
      }
      result(hands, width, height, performance.now() - sampleTime, sampleTime)
      if (hands.length) misses = 0
      else if (++misses >= 12 && now >= directRetryAt) {
        direct = !direct
        reportedSource = null
        misses = 0
        diagnostic(direct ? 'main: probing direct video' : 'main: probing canvas')
      }
    } catch (error) {
      fail('main/inference:' + errorKind(error))
    } finally {
      busy = false
    }
  }
  if (!context) {
    // Report asynchronously, so the caller can first install its disposer.
    queueMicrotask(() => fail('main/canvas-unavailable'))
    return close
  }
  Promise.resolve()
    .then(load)
    .then((value) => {
      if (!active) {
        try {
          value.close()
        } catch {}
        return
      }
      detector = value
      clearTimeout(deadline)
      diagnostic('main: model ready, waiting for frame')
      ready()
      firstFrameWait = setTimeout(() => fail('main/frame-timeout'), 10000)
      next()
    })
    .catch((error) => fail('main/model-init:' + errorKind(error)))
  return close
}

// Only a fixed exception category is shown; never display model paths,
// internal error messages, device identifiers, or camera contents.
/** @param {unknown} error */
function errorKind(error) {
  const name = error && typeof error === 'object' && 'name' in error ? error.name : ''
  return typeof name === 'string' &&
    [
      'CompileError',
      'LinkError',
      'RuntimeError',
      'SecurityError',
      'NotSupportedError',
      'NotAllowedError',
      'NetworkError',
      'InvalidStateError',
      'AbortError',
      'TypeError',
      'RangeError',
      'Error',
    ].includes(name)
    ? name
    : 'UnknownError'
}

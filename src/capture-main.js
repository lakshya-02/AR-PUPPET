/** @typedef {{landmarks:{x:number,y:number,z:number}[],label:string,score:number}} Observation */
/** @typedef {{detectForVideo:(image:HTMLCanvasElement,time:number)=>{landmarks:{x:number,y:number,z:number}[][],handedness:{categoryName:string,score:number}[][]},setOptions:(options:{numHands:number})=>Promise<void>,close:()=>void}} Detector */

/**
 * A bounded compatibility path, independent of ImageBitmap and worker WebGL.
 * Video frames and the model remain entirely in this page.
 * @param {HTMLVideoElement} video
 * @param {()=>number} count
 * @param {()=>void} clearHands
 * @param {()=>void} ready
 * @param {(hands:Observation[],width:number,height:number,processingMs:number,sampleTime:number)=>void} result
 * @param {()=>void} failed
 * @param {()=>Promise<Detector>} load
 */
export function trackOnMain(video, count, clearHands, ready, result, failed, load) {
  let active = true,
    busy = false,
    callback = 0,
    lastFrame = -1,
    lastRun = -Infinity
  let width = 0,
    height = 0,
    limit = 2
  /** @type {Detector | null} */
  let detector = null
  const frame = document.createElement('canvas')
  const context = frame.getContext('2d')
  const rvfc = typeof video.requestVideoFrameCallback === 'function'
  const next = () => {
    if (active) callback = rvfc ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick)
  }
  const close = () => {
    if (!active) return
    active = false
    clearTimeout(deadline)
    if (callback) {
      if (rvfc) video.cancelVideoFrameCallback(callback)
      else cancelAnimationFrame(callback)
    }
    try {
      detector?.close()
    } catch {}
    detector = null
  }
  const fail = () => {
    if (!active) return
    close()
    failed()
  }
  let deadline = setTimeout(fail, 50000)

  /** @param {number} _now @param {VideoFrameCallbackMetadata} [metadata] */
  async function tick(_now, metadata) {
    if (!active) return
    next()
    const now = performance.now()
    const time = metadata?.mediaTime ?? video.currentTime
    // The fallback is synchronous inference on the UI thread: cap to 15
    // frames/s, never catch up, and never process the same frame twice.
    if (
      !detector ||
      !context ||
      busy ||
      now - lastRun < 1000 / 15 ||
      time === lastFrame ||
      video.readyState < 2 ||
      !video.videoWidth ||
      !video.videoHeight
    )
      return
    const current = detector
    busy = true
    lastFrame = time
    lastRun = now
    try {
      const numHands = count()
      if (limit !== numHands) {
        deadline = setTimeout(fail, 50000)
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
      context.drawImage(video, 0, 0, width, height)
      const detected = current.detectForVideo(frame, sampleTime)
      if (!active || count() !== numHands) return
      const hands = detected.landmarks.map((landmarks, i) => {
        const { categoryName: label, score } = detected.handedness[i][0]
        return { landmarks, label, score }
      })
      result(hands, width, height, performance.now() - sampleTime, sampleTime)
    } catch {
      fail()
    } finally {
      busy = false
    }
  }
  if (!context) {
    // Report asynchronously, so the caller can first install its disposer.
    queueMicrotask(fail)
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
      ready()
      next()
    })
    .catch(fail)
  return close
}

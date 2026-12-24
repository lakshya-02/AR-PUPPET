import { trackOnMain } from './capture-main.js'

/**
 * @typedef {{landmarks: {x:number,y:number,z:number}[], label:string, score:number}} Observation
 * @param {HTMLVideoElement} video
 * @param {()=>number} count
 * @param {()=>void} clearHands
 * @param {()=>void} ready
 * @param {(hands:Observation[],width:number,height:number,processingMs:number,sampleTime:number)=>void} result
 * @param {(reason?:string)=>void} failed
 * @param {()=>Promise<import('./capture-main.js').Detector>} [loadMain]
 * @param {(phase:string)=>void} [diagnostic]
 */
export function track(video, count, clearHands, ready, result, failed, loadMain, diagnostic = () => {}) {
  // iOS WebKit variants may lack worker WebGL, or MediaPipe may choose its
  // document canvas fallback inside a worker based on the browser UA.
  // Use the DOM-backed detector there, and recover once from unexpected
  // worker/frame failures on other browsers.
  if (
    loadMain &&
    (needsMainTracking(navigator) ||
      typeof Worker !== 'function' ||
      typeof createImageBitmap !== 'function')
  )
    return trackOnMain(video, count, clearHands, ready, result, failed, loadMain, diagnostic)
  let active = true
  let fallback = false
  let dispose = () => {}
  const recover = () => {
    if (!active || fallback) return
    fallback = true
    dispose()
    if (!loadMain) return failed('worker/failure')
    clearHands()
    dispose = trackOnMain(video, count, clearHands, ready, result, failed, loadMain, diagnostic)
  }
  try {
    diagnostic('worker: loading model')
    dispose = trackWorker(
      video,
      count,
      clearHands,
      () => {
        diagnostic('worker: model ready')
        ready()
      },
      result,
      recover,
    )
  } catch {
    recover()
  }
  return () => {
    if (!active) return
    active = false
    dispose()
  }
}

/** @param {{userAgent?:string, platform?:string, maxTouchPoints?:number}} browser */
export function needsMainTracking(browser) {
  return (
    /iPhone|iPad|iPod/i.test(browser.userAgent || '') ||
    ((browser.maxTouchPoints || 0) > 1 && /Mac/i.test(browser.platform || browser.userAgent || ''))
  )
}

/**
 * @param {HTMLVideoElement} video
 * @param {()=>number} count
 * @param {()=>void} clearHands
 * @param {()=>void} ready
 * @param {(hands:Observation[],width:number,height:number,processingMs:number,sampleTime:number)=>void} result
 * @param {()=>void} failed
 */
function trackWorker(video, count, clearHands, ready, result, failed) {
  const worker = new Worker(new URL('./landmarks.js', import.meta.url), { type: 'module' })
  let active = true
  let deadline = 0
  const arm = () => {
    deadline = setTimeout(failed, 50000)
  }
  arm()
  worker.onerror = worker.onmessageerror = () => {
    if (active) failed()
  }
  let lastTime = -1,
    latestTime = -1,
    busy = false,
    sourceWidth = 0,
    sourceHeight = 0,
    capturedAt = 0
  let callback = 0
  const currentFrame =
    typeof video.requestVideoFrameCallback === 'function'
      ? video.requestVideoFrameCallback.bind(video)
      : undefined
  function nextFrame() {
    callback = currentFrame ? currentFrame(tick) : requestAnimationFrame(tick)
  }
  /** @param {number} _now @param {VideoFrameCallbackMetadata} [metadata] */
  function tick(_now, metadata) {
    if (!active) return
    // Media time identifies a presented frame, unlike the advancing playback
    // clock. RAF-only browsers retain the existing currentTime fallback.
    latestTime = metadata?.mediaTime ?? video.currentTime
    nextFrame()
    void submitFrame()
  }
  async function submitFrame() {
    if (!active || busy || video.readyState < 2 || latestTime === lastTime) return
    busy = true
    arm()
    lastTime = latestTime
    if (sourceWidth !== video.videoWidth || sourceHeight !== video.videoHeight) {
      sourceWidth = video.videoWidth
      sourceHeight = video.videoHeight
      clearHands()
    }
    const time = (capturedAt = performance.now())
    /** @type {ImageBitmap|undefined} */
    let image
    try {
      image = await createImageBitmap(video)
      if (!active) return image.close()
      worker.postMessage({ image, time, numHands: count() }, [image])
    } catch {
      image?.close()
      if (active) failed()
    }
  }
  worker.onmessage = ({ data }) => {
    if (!active) return
    clearTimeout(deadline)
    if (data.error) return failed()
    if (data.ready) {
      ready()
      nextFrame()
      return
    }
    busy = false
    if (
      video.videoWidth === sourceWidth &&
      video.videoHeight === sourceHeight &&
      data.numHands === count()
    )
      result(data.hands, sourceWidth, sourceHeight, performance.now() - capturedAt, capturedAt)
    // A frame may have arrived and been skipped while this inference was
    // busy. Use that latest displayed frame now instead of waiting for an
    // additional camera callback; at most one inference remains in flight.
    void submitFrame()
  }
  return () => {
    if (!active) return
    active = false
    clearTimeout(deadline)
    if (callback) {
      if (currentFrame) video.cancelVideoFrameCallback(callback)
      else cancelAnimationFrame(callback)
    }
    worker.terminate()
  }
}

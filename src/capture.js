/**
 * @typedef {{landmarks: {x:number,y:number,z:number}[], label:string, score:number}} Observation
 * @param {HTMLVideoElement} video
 * @param {()=>number} count
 * @param {()=>void} clearHands
 * @param {()=>void} ready
 * @param {(hands:Observation[],width:number,height:number)=>void} result
 * @param {()=>void} failed
 */
export function track(video, count, clearHands, ready, result, failed) {
  const worker = new Worker(new URL('./landmarks.js', import.meta.url), { type: 'module' })
  let active = true
  let deadline = 0
  const arm = () => {
    deadline = setTimeout(failed, 30000)
  }
  arm()
  worker.onerror = worker.onmessageerror = failed
  let lastTime = -1,
    busy = false,
    sourceWidth = 0,
    sourceHeight = 0
  let callback = 0
  const currentFrame =
    typeof video.requestVideoFrameCallback === 'function'
      ? video.requestVideoFrameCallback.bind(video)
      : undefined
  function nextFrame() {
    callback = currentFrame ? currentFrame(tick) : requestAnimationFrame(tick)
  }
  async function tick() {
    if (!active) return
    nextFrame()
    if (busy || video.readyState < 2 || video.currentTime === lastTime) return
    busy = true
    arm()
    lastTime = video.currentTime
    if (sourceWidth !== video.videoWidth || sourceHeight !== video.videoHeight) {
      sourceWidth = video.videoWidth
      sourceHeight = video.videoHeight
      clearHands()
    }
    const time = performance.now()
    try {
      const image = await createImageBitmap(video)
      if (!active) return image.close()
      worker.postMessage({ image, time, numHands: count() }, [image])
    } catch {
      failed()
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
      video.videoWidth !== sourceWidth ||
      video.videoHeight !== sourceHeight ||
      data.numHands !== count()
    )
      return

    result(data.hands, sourceWidth, sourceHeight)
  }
  return () => {
    active = false
    clearTimeout(deadline)
    if (callback) {
      if (currentFrame) video.cancelVideoFrameCallback(callback)
      else cancelAnimationFrame(callback)
    }
    worker.terminate()
  }
}

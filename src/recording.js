const frameInterval = 1000 / 30
const background = '#22242d'
const supportedTypes = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
]

/**
 * @param {CanvasRenderingContext2D} context
 * @param {HTMLVideoElement | HTMLCanvasElement} source
 * @param {number} width
 * @param {number} height
 */
function drawCover(context, source, width, height) {
  const sourceWidth = ('videoWidth' in source ? source.videoWidth : 0) || source.width
  const sourceHeight = ('videoHeight' in source ? source.videoHeight : 0) || source.height
  if (!sourceWidth || !sourceHeight) return
  const scale = Math.max(width / sourceWidth, height / sourceHeight)
  const cropWidth = width / scale
  const cropHeight = height / scale
  context.drawImage(
    source,
    (sourceWidth - cropWidth) / 2,
    (sourceHeight - cropHeight) / 2,
    cropWidth,
    cropHeight,
    0,
    0,
    width,
    height,
  )
}

/**
 * @param {CanvasRenderingContext2D} context
 * @param {{width: number, height: number, video: HTMLVideoElement, puppet: HTMLCanvasElement, mirrored: boolean}} sources
 */
export function drawComposite(context, { width, height, video, puppet, mirrored }) {
  context.fillStyle = background
  context.fillRect(0, 0, width, height)
  if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
    if (mirrored) {
      context.save()
      context.translate(width, 0)
      context.scale(-1, 1)
    }
    drawCover(context, video, width, height)
    if (mirrored) context.restore()
  }
  drawCover(context, puppet, width, height)
}

function codec() {
  return supportedTypes.find((type) => MediaRecorder.isTypeSupported(type))
}

/**
 * @param {{stage: HTMLElement, video: HTMLVideoElement, puppet: HTMLCanvasElement, mirrored: () => boolean, audio?: {stream: MediaStream, release: () => void} | null}} options
 * @returns {{mimeType: string, start: () => Promise<Blob>, stop: () => Promise<Blob>, cancel: () => void, capture: (now: number) => void}}
 */
export function createRecording({ stage, video, puppet, mirrored, audio }) {
  if (
    typeof MediaRecorder !== 'function' ||
    typeof HTMLCanvasElement.prototype.captureStream !== 'function'
  )
    throw new Error('Video recording is not supported in this browser.')

  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not create the video compositor.')
  const width = Math.max(2, Math.floor(stage.clientWidth / 2) * 2)
  const height = Math.max(2, Math.floor(stage.clientHeight / 2) * 2)
  canvas.width = width
  canvas.height = height
  const stream = canvas.captureStream(30)
  for (const track of audio?.stream?.getAudioTracks() || []) stream.addTrack(track)
  const type = codec()
  let recorder
  try {
    recorder = type ? new MediaRecorder(stream, { mimeType: type }) : new MediaRecorder(stream)
  } catch (error) {
    for (const track of stream.getTracks()) track.stop()
    audio?.release()
    throw error
  }
  /** @type {Blob[]} */
  const chunks = []
  let lastDraw = -Infinity
  let started = false
  let settled = false
  let released = false
  /** @type {(blob: Blob) => void} */
  let resolveStop = () => {}
  /** @type {(error: Error) => void} */
  let rejectStop = () => {}
  /** @type {Promise<Blob>} */
  const stopped = new Promise((resolve, reject) => {
    resolveStop = resolve
    rejectStop = reject
  })
  const release = () => {
    if (released) return
    released = true
    for (const track of stream.getTracks()) track.stop()
    audio?.release()
  }
  recorder.addEventListener('dataavailable', (event) => {
    if (event.data.size) chunks.push(event.data)
  })
  recorder.addEventListener(
    'error',
    /** @param {Event & {error?: Error}} event */
    (event) => {
      release()
      if (settled) return
      settled = true
      rejectStop(event.error || new Error('Video recording failed.'))
    },
    { once: true },
  )
  recorder.addEventListener(
    'stop',
    () => {
      release()
      if (settled) return
      settled = true
      if (!chunks.length) {
        rejectStop(new Error('The browser did not produce a video recording.'))
        return
      }
      resolveStop(new Blob(chunks, { type: recorder.mimeType || 'video/webm' }))
    },
    { once: true },
  )
  /** @param {number} now */
  const draw = (now) => {
    if (!started || released) return
    if (recorder.state === 'inactive') {
      drawComposite(context, { width, height, video, puppet, mirrored: mirrored() })
      try {
        recorder.start(1000)
      } catch (error) {
        release()
        settled = true
        rejectStop(error instanceof Error ? error : new Error('Video recording failed.'))
        return
      }
    }
    if (recorder.state !== 'recording') return
    if (now - lastDraw >= frameInterval) {
      drawComposite(context, { width, height, video, puppet, mirrored: mirrored() })
      lastDraw = now
    }
  }

  return {
    capture: draw,
    get mimeType() {
      return recorder.mimeType
    },
    start() {
      if (started || released) throw new Error('A recording is already active.')
      started = true
      return stopped
    },
    stop() {
      if (recorder.state !== 'recording') throw new Error('There is no active recording to stop.')
      recorder.stop()
      return stopped
    },
    cancel() {
      if (recorder.state === 'recording') recorder.stop()
      settled = true
      release()
    },
  }
}

import { drawHandFocus } from './hand-focus.js'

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

/** @typedef {import('./hand-focus.js').HandFocusRegion} HandFocusRegion */
/** @typedef {{curtains: boolean, floor: boolean, warm: boolean, live: boolean, dark: boolean}} TheatreStyle */

/** @param {CanvasRenderingContext2D} context @param {number} width @param {number} height @param {TheatreStyle} style */
function drawTheatre(context, width, height, style) {
  if (style.curtains) {
    const edge = width * 0.1
    context.save()
    context.globalAlpha = style.live ? 0.54 : 1
    // Match the stage's scalloped valance and folded side curtains.
    for (let i = 0; i < 8; i++) {
      const center = ((i + 0.5) * width) / 8
      context.beginPath()
      context.ellipse(center, 0, width / 16, height * 0.035, 0, 0, Math.PI)
      context.fillStyle = '#ffc855'
      context.fill()
      context.beginPath()
      context.ellipse(center, 0, (width / 16) * 0.9, height * 0.027, 0, 0, Math.PI)
      context.fillStyle = '#9f1130'
      context.fill()
    }
    for (const side of [1, -1]) {
      context.save()
      if (side === -1) {
        context.translate(width, 0)
        context.scale(-1, 1)
      }
      const fold = context.createLinearGradient(0, 0, edge, 0)
      for (const [offset, color] of /** @type {[number, string][]} */ ([
        [0, '#400000'],
        [0.13, '#bc0202'],
        [0.23, '#830000'],
        [0.36, '#400000'],
        [0.49, '#bc0202'],
        [0.59, '#830000'],
        [0.72, '#400000'],
        [0.85, '#bc0202'],
        [1, '#400000'],
      ]))
        fold.addColorStop(offset, color)
      context.fillStyle = fold
      context.beginPath()
      context.moveTo(0, 0)
      context.lineTo(edge, 0)
      context.lineTo(edge * 0.45, height * 0.32)
      context.lineTo(edge * 0.19, height * 0.6)
      context.lineTo(edge * 0.53, height)
      context.lineTo(0, height)
      context.closePath()
      context.fill()
      context.restore()
    }
    context.restore()
  }
  if (style.floor) {
    const top = height * (style.live ? 0.96 : 0.88)
    context.save()
    context.globalAlpha = style.live ? 0.68 : 1
    const boards = context.createLinearGradient(0, top, 0, height)
    boards.addColorStop(0, '#923e25')
    boards.addColorStop(0.55, '#e29554')
    boards.addColorStop(0.56, '#ffc672')
    boards.addColorStop(0.62, '#d99840')
    boards.addColorStop(0.63, '#76271b')
    context.fillStyle = boards
    context.fillRect(0, top, width, height - top)
    context.fillStyle = '#50221e55'
    for (let x = 0; x < width; x += width * 0.08) context.fillRect(x, top, 1, height - top)
    context.fillStyle = '#ffc45c'
    context.fillRect(0, top, width, Math.min(4, height - top))
    context.restore()
  }
}

/**
 * @param {CanvasRenderingContext2D} context
 * @param {{width: number, height: number, video: HTMLVideoElement, puppet: HTMLCanvasElement, mirrored: boolean, theatre?: TheatreStyle, handFocus?: HandFocusRegion[] | null}} sources
 */
export function drawComposite(context, { width, height, video, puppet, mirrored, theatre, handFocus }) {
  context.fillStyle = background
  if (theatre?.warm && !theatre.live) {
    const warm = context.createRadialGradient(
      width / 2,
      height * 0.24,
      0,
      width / 2,
      height * 0.24,
      Math.hypot(width / 2, height * 0.76),
    )
    warm.addColorStop(0, theatre.dark ? '#854026' : '#fff2c5')
    warm.addColorStop(1, theatre.dark ? '#271415' : '#ffce92')
    context.fillStyle = warm
  }
  context.fillRect(0, 0, width, height)
  const hasCamera = video.readyState >= 2 && video.videoWidth && video.videoHeight
  if (hasCamera && handFocus != null) {
    // Both preview and export use the same focus policy. An empty region
    // list intentionally keeps the entire camera softened during hand loss.
    // Never fall through to unfiltered camera pixels while focus is enabled.
    drawHandFocus(context, video, width, height, mirrored, handFocus)
  } else if (hasCamera) {
    if (mirrored) {
      context.save()
      context.translate(width, 0)
      context.scale(-1, 1)
    }
    drawCover(context, video, width, height)
    if (mirrored) context.restore()
  }
  if (theatre) drawTheatre(context, width, height, theatre)
  drawCover(context, puppet, width, height)
}

function codec() {
  return supportedTypes.find((type) => MediaRecorder.isTypeSupported(type))
}

/**
 * @param {{stage: HTMLElement, video: HTMLVideoElement, puppet: HTMLCanvasElement, mirrored: () => boolean, theatre?: () => TheatreStyle, handFocus?: (width:number,height:number)=>HandFocusRegion[] | null, audio?: {stream: MediaStream, release: () => void} | null}} options
 * @returns {{mimeType: string, start: () => Promise<Blob>, stop: () => Promise<Blob>, cancel: () => void, capture: (now: number) => void}}
 */
export function createRecording({ stage, video, puppet, mirrored, theatre, handFocus, audio }) {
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
  // Cleanup may race camera shutdown or the closing audio context. Always
  // attempt every release; a stale track must not strand the final Blob promise.
  const releaseInputs = () => {
    for (const track of stream.getTracks()) {
      try {
        track.stop()
      } catch {}
    }
    try {
      audio?.release()
    } catch {}
  }
  let recorder
  try {
    for (const track of audio?.stream?.getAudioTracks() || []) stream.addTrack(track)
    const type = codec()
    recorder = type ? new MediaRecorder(stream, { mimeType: type }) : new MediaRecorder(stream)
  } catch (error) {
    releaseInputs()
    throw error
  }
  /** @type {Blob[]} */
  const chunks = []
  let lastDraw = -Infinity
  let started = false
  let ending = false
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
    releaseInputs()
  }
  /** @param {Error} error */
  const fail = (error) => {
    if (settled) return
    const wasEnding = ending
    ending = settled = true
    try {
      if (!wasEnding && recorder.state === 'recording') recorder.stop()
    } catch {
      // Preserve the original recording error even if the platform rejects stop.
    } finally {
      try {
        release()
      } finally {
        rejectStop(error)
      }
    }
  }
  recorder.addEventListener('dataavailable', (event) => {
    if (event.data.size) chunks.push(event.data)
  })
  recorder.addEventListener(
    'error',
    /** @param {Event & {error?: Error}} event */
    (event) => {
      fail(event.error || new Error('Video recording failed.'))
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
    if (!started || ending || released) return
    try {
      if (recorder.state === 'inactive') {
        drawComposite(context, {
          width,
          height,
          video,
          puppet,
          mirrored: mirrored(),
          theatre: theatre?.(),
          handFocus: handFocus?.(width, height) ?? null,
        })
        recorder.start(1000)
        lastDraw = now
      }
      if (recorder.state !== 'recording') return
      if (now - lastDraw >= frameInterval) {
        drawComposite(context, {
          width,
          height,
          video,
          puppet,
          mirrored: mirrored(),
          theatre: theatre?.(),
          handFocus: handFocus?.(width, height) ?? null,
        })
        lastDraw = now
      }
    } catch (error) {
      fail(error instanceof Error ? error : new Error('Video recording failed.'))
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
      if (!started) throw new Error('There is no active recording to stop.')
      if (ending || settled) return stopped
      if (recorder.state !== 'recording') {
        fail(new Error('Recording stopped before the first frame. Try again.'))
        return stopped
      }
      ending = true
      try {
        recorder.stop()
      } catch (error) {
        fail(error instanceof Error ? error : new Error('Could not stop video recording.'))
      }
      return stopped
    },
    cancel() {
      if (started) fail(new Error('Recording cancelled.'))
      else release()
    },
  }
}

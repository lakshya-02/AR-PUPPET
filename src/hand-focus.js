/**
 * Approximate hand focus, not human/person segmentation. The generous ellipse
 * keeps fingertips and wrist clear; all other camera pixels are downsampled.
 * @typedef {{x:number,y:number,rx:number,ry:number}} HandFocusRegion
 */

/**
 * @param {{scale:number, markers:{x:number,y:number}[], palm?:{x:number,y:number}[]}} projected
 * @param {number} width
 * @param {number} height
 * @returns {HandFocusRegion | null}
 */
export function handFocusRegion(projected, width, height) {
  if (!projected.palm?.length || projected.markers.length !== 5 || !(projected.scale > 0)) return null
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity
  for (const points of [projected.palm, projected.markers])
    for (const p of points) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null
      left = Math.min(left, p.x)
      right = Math.max(right, p.x)
      top = Math.min(top, height - p.y)
      bottom = Math.max(bottom, height - p.y)
    }
  if (right < 0 || left > width || bottom < 0 || top > height) return null
  const pad = Math.max(9, Math.min(projected.scale * 0.14, 36))
  return {
    x: (left + right) / 2,
    y: (top + bottom) / 2,
    rx: Math.max(1, ((right - left) * Math.SQRT2) / 2 + pad),
    ry: Math.max(1, ((bottom - top) * Math.SQRT2) / 2 + pad),
  }
}

/** @type {WeakMap<CanvasRenderingContext2D,HTMLCanvasElement>} */
const scratch = new WeakMap()

/** @param {CanvasRenderingContext2D} ctx @param {HTMLVideoElement} video @param {number} width @param {number} height @param {boolean} mirror @param {number} aspectWidth @param {number} aspectHeight */
function cover(ctx, video, width, height, mirror, aspectWidth = width, aspectHeight = height) {
  const scale = Math.max(aspectWidth / video.videoWidth, aspectHeight / video.videoHeight)
  const sw = aspectWidth / scale,
    sh = aspectHeight / scale
  ctx.save()
  try {
    if (mirror) {
      ctx.translate(width, 0)
      ctx.scale(-1, 1)
    }
    ctx.drawImage(
      video,
      (video.videoWidth - sw) / 2,
      (video.videoHeight - sh) / 2,
      sw,
      sh,
      0,
      0,
      width,
      height,
    )
  } finally {
    ctx.restore()
  }
}

/**
 * Draw the mirrored cover crop once downsampled, then the sharp crop clipped
 * to valid tracked hand regions. No source is sent anywhere. When tracking is
 * lost there are no sharp regions; failure leaves a neutral opaque backdrop.
 * @param {CanvasRenderingContext2D} context
 * @param {HTMLVideoElement} video
 * @param {number} width
 * @param {number} height
 * @param {boolean} mirror
 * @param {HandFocusRegion[]} hands
 */
export function drawHandFocus(context, video, width, height, mirror, hands) {
  context.save()
  try {
    context.fillStyle = '#22242d'
    context.fillRect(0, 0, width, height)
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return
    let small = scratch.get(context)
    if (!small) {
      small = context.canvas.ownerDocument.createElement('canvas')
      scratch.set(context, small)
    }
    const sw = Math.max(2, Math.round(width / 17)),
      sh = Math.max(2, Math.round(height / 17))
    if (small.width !== sw) small.width = sw
    if (small.height !== sh) small.height = sh
    const low = small.getContext('2d')
    if (!low) return
    low.imageSmoothingEnabled = true
    low.imageSmoothingQuality = 'high'
    cover(low, video, sw, sh, mirror, width, height)
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(small, 0, 0, width, height)
    if (hands.length) {
      context.beginPath()
      for (const hand of hands) {
        context.moveTo(hand.x + hand.rx, hand.y)
        context.ellipse(hand.x, hand.y, hand.rx, hand.ry, 0, 0, Math.PI * 2)
      }
      context.clip()
      cover(context, video, width, height, mirror)
    }
  } catch {
    // If the camera has changed mid-frame, leave the opaque backdrop rather
    // than showing an unblurred full frame.
  } finally {
    context.restore()
  }
}

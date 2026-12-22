import { HandLandmarker } from '@mediapipe/tasks-vision'
import loader from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url'
import wasm from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url'

async function initialize() {
  const load = (delegate) =>
    HandLandmarker.createFromOptions(
      {
        wasmLoaderPath: new URL(loader, self.location.href).href,
        wasmBinaryPath: new URL(wasm, self.location.href).href,
      },
      {
        baseOptions: { modelAssetPath: '/hand_landmarker.task', delegate },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.62,
        minHandPresenceConfidence: 0.58,
        minTrackingConfidence: 0.55,
      },
    )
  const detector = await load('GPU').catch(() => load('CPU'))
  let limit = 2
  self.onmessage = async ({ data: { image, time, numHands } }) => {
    try {
      if (limit !== numHands) {
        await detector.setOptions({ numHands })
        limit = numHands
      }
      const result = detector.detectForVideo(image, time)
      const hands = result.landmarks.map((landmarks, i) => {
        const { categoryName: label, score } = result.handedness[i][0]
        return { landmarks, label, score }
      })
      self.postMessage({ hands, numHands })
    } catch {
      self.postMessage({ error: true })
    } finally {
      image.close()
    }
  }
  self.postMessage({ ready: true })
}
initialize().catch(() => {
  self.postMessage({ error: true })
})

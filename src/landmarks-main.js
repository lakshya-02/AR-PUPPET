/// <reference types="vite/client" />
import { HandLandmarker } from '@mediapipe/tasks-vision'
import loader from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasm from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'

// Lazy-loaded only for incompatible worker/bitmap paths. An explicit DOM
// canvas avoids MediaPipe's OffscreenCanvas selection on iOS WebKit.
// Use its matched classic loader/WASM pair: the window path injects a script,
// whereas workers dynamically import the ES-module loader.
export async function createMainDetector() {
  return HandLandmarker.createFromOptions(
    {
      wasmLoaderPath: new URL(loader, location.href).href,
      wasmBinaryPath: new URL(wasm, location.href).href,
    },
    {
      baseOptions: { modelAssetPath: '/hand_landmarker.task', delegate: 'CPU' },
      canvas: document.createElement('canvas'),
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.62,
      minHandPresenceConfidence: 0.58,
      minTrackingConfidence: 0.55,
    },
  )
}

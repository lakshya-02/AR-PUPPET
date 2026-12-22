import { LoadingManager } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

export const segments = [
  'Head',
  'Torso',
  ...['Left', 'Right'].flatMap((side) =>
    ['UpperArm', 'Forearm', 'Hand', 'Thigh', 'Shin', 'Foot'].map((name) => side + name),
  ),
]

function requireValid(ok) {
  if (!ok) throw Error('Unsupported or over-budget puppet')
}

function unpack(bytes) {
  const view = new DataView(bytes)
  const uint = (offset) => view.getUint32(offset, true)
  let json = bytes,
    binary
  if (uint(0) === 0x46546c67) {
    requireValid(uint(4) === 2 && uint(8) === bytes.byteLength && uint(16) === 0x4e4f534a)
    const end = 20 + uint(12)
    requireValid(end % 4 === 0 && end <= bytes.byteLength)
    json = bytes.slice(20, end)
    if (end < bytes.byteLength) {
      requireValid(uint(end + 4) === 0x004e4942 && end + 8 + uint(end) === bytes.byteLength)
      binary = new Uint8Array(bytes, end + 8)
    }
  }
  const doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json), (key, value) => {
    requireValid(
      !['__proto__', 'constructor', 'prototype', 'extensions', 'sparse', 'targets'].includes(key),
    )
    if (key === 'extras') return undefined
    if (typeof value === 'number') requireValid(Number.isFinite(value))
    return value
  })
  return { doc, binary }
}

function embedded(uri, type) {
  const prefix = 'data:' + type + ';base64,'
  requireValid(typeof uri === 'string' && uri.startsWith(prefix))
  return Uint8Array.from(atob(uri.slice(prefix.length)), (c) => c.charCodeAt(0))
}

function dataUrl(data, type) {
  let raw = ''
  for (let i = 0; i < data.length; i += 8192) raw += String.fromCharCode(...data.subarray(i, i + 8192))
  return 'data:' + type + ';base64,' + btoa(raw)
}

// Bound decoded dimensions before passing encoded data to the browser's decoder.
function pixels(bytes, type) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let w, h
  if (type === 'image/png') {
    requireValid(
      view.getUint32(0) === 0x89504e47 &&
        view.getUint32(4) === 0x0d0a1a0a &&
        view.getUint32(12) === 0x49484452,
    )
    w = view.getUint32(16)
    h = view.getUint32(20)
  } else {
    requireValid(type === 'image/jpeg' && view.getUint16(0) === 0xffd8)
    for (let i = 2; i < bytes.length;) {
      requireValid(bytes[i] === 255)
      const marker = bytes[i + 1],
        size = view.getUint16(i + 2)
      requireValid(size >= 2 && marker !== 0xda)
      if ([192, 193, 194].includes(marker)) {
        h = view.getUint16(i + 5)
        w = view.getUint16(i + 7)
        break
      }
      i += size + 2
    }
  }
  requireValid(w > 0 && h > 0 && w <= 2048 && h <= 2048)
  return w * h
}

const index = (n) => Number.isSafeInteger(n) && n >= 0
function validate({ doc, binary }) {
  requireValid(doc.asset.version === '2.0')
  for (const [key, max] of Object.entries({
    scenes: 1,
    nodes: 64,
    meshes: 32,
    materials: 32,
    textures: 8,
    images: 8,
    samplers: 8,
    buffers: 8,
    bufferViews: 128,
    accessors: 128,
    animations: 0,
    skins: 0,
    extensionsRequired: 0,
    cameras: 0,
  })) {
    const list = doc[key] ?? []
    requireValid(Array.isArray(list) && list.length <= max)
  }
  const buffers = doc.buffers.map(({ uri, byteLength }, i) => {
    const data =
      i === 0 && binary
        ? binary
        : embedded(
            uri,
            uri?.startsWith('data:application/gltf-buffer;')
              ? 'application/gltf-buffer'
              : 'application/octet-stream',
          )
    requireValid(index(byteLength) && byteLength <= data.length && data.length - byteLength <= 3)
    return data.subarray(0, byteLength)
  })
  let total = 0
  const views = doc.bufferViews.map(({ buffer, byteOffset = 0, byteLength, byteStride }) => {
    requireValid(
      index(buffer) &&
        index(byteOffset) &&
        index(byteLength) &&
        byteOffset + byteLength <= buffers[buffer].length,
    )
    requireValid(
      byteStride === undefined ||
        (index(byteStride) && byteStride >= 4 && byteStride <= 252 && byteStride % 4 === 0),
    )
    total += byteLength
    requireValid(total <= 24 * 1024 * 1024)
    return buffers[buffer].subarray(byteOffset, byteOffset + byteLength)
  })
  let area = 0,
    encoded = 0
  for (const image of doc.images || []) {
    const type = image.mimeType ?? image.uri?.slice(5, image.uri.indexOf(';'))
    requireValid(['image/png', 'image/jpeg'].includes(type))
    const data = image.uri === undefined ? views[image.bufferView] : embedded(image.uri, type)
    encoded += data.byteLength
    requireValid(encoded <= 12 * 1024 * 1024)
    area += pixels(data, type)
    requireValid(area <= 4194304)
    // Use only data URLs, including for GLB images. No temporary object URL to leak on failure.
    if (image.uri === undefined) {
      image.uri = dataUrl(data, type)
      delete image.bufferView
    }
  }
  for (const texture of doc.textures || [])
    requireValid(index(texture.source) && doc.images[texture.source])
  for (const a of doc.accessors) {
    requireValid(index(a.componentType) && typeof a.type === 'string')
    const width = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[a.componentType]
    const size = width * { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type]
    const stride = doc.bufferViews[a.bufferView].byteStride ?? size
    const offset = a.byteOffset ?? 0
    requireValid(
      index(a.bufferView) &&
        index(a.count) &&
        a.count > 0 &&
        index(offset) &&
        stride >= size &&
        offset + (a.count - 1) * stride + size <= views[a.bufferView].length,
    )
  }
  const seen = new Set(),
    names = new Set()
  let vertices = 0,
    indices = 0
  function visit(i, depth) {
    requireValid(index(i) && !seen.has(i) && depth <= 12)
    seen.add(i)
    const node = doc.nodes[i]
    for (const [key, n] of Object.entries({ matrix: 16, translation: 3, rotation: 4, scale: 3 })) {
      const values = node[key]
      if (values !== undefined)
        requireValid(Array.isArray(values) && values.length === n && values.every(Number.isFinite))
    }
    requireValid(node.skin === undefined && (!node.children || Array.isArray(node.children)))
    if (node.mesh !== undefined) {
      requireValid(
        index(node.mesh) &&
          segments.includes(node.name) &&
          !names.has(node.name) &&
          !node.children?.length,
      )
      names.add(node.name)
      const primitives = doc.meshes[node.mesh].primitives
      requireValid(Array.isArray(primitives) && primitives.length === 1)
      const { attributes, indices: element, mode = 4 } = primitives[0]
      requireValid(mode === 4 && index(attributes.POSITION))
      const pos = doc.accessors[attributes.POSITION]
      requireValid(pos.type === 'VEC3' && pos.componentType === 5126)
      for (const [name, id] of Object.entries(attributes)) {
        requireValid(
          ['POSITION', 'NORMAL', 'COLOR_0', 'TANGENT', 'TEXCOORD_0', 'TEXCOORD_1'].includes(name) &&
            index(id) &&
            doc.accessors[id].count === pos.count,
        )
      }
      vertices += pos.count
      if (element !== undefined) {
        const a = doc.accessors[element]
        requireValid(
          index(element) && a.type === 'SCALAR' && [5121, 5123, 5125].includes(a.componentType),
        )
        requireValid(indices + a.count <= 450000)
        const data = views[a.bufferView]
        const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
        const bytes = a.componentType === 5121 ? 1 : a.componentType === 5123 ? 2 : 4
        requireValid(!doc.bufferViews[a.bufferView].byteStride)
        for (let j = 0; j < a.count; j++) {
          const offset = (a.byteOffset ?? 0) + j * bytes
          const value =
            bytes === 1
              ? view.getUint8(offset)
              : bytes === 2
                ? view.getUint16(offset, true)
                : view.getUint32(offset, true)
          requireValid(value < pos.count)
        }
        indices += a.count
      } else indices += pos.count
      requireValid(vertices <= 150000 && indices <= 450000 && indices % 3 === 0)
    }
    for (const child of node.children || []) visit(child, depth + 1)
  }
  requireValid(Array.isArray(doc.scenes[0].nodes))
  for (const root of doc.scenes[0].nodes) visit(root, 0)
  requireValid(seen.size === doc.nodes.length)
  for (const name of segments) if (!names.has(name)) throw Error('Invalid segment ' + name)
  if (binary) doc.buffers[0].uri = dataUrl(binary, 'application/octet-stream')
  return doc
}

export async function loadPuppet(file) {
  requireValid(file.size <= 12 * 1024 * 1024)
  const doc = validate(unpack(await file.arrayBuffer()))
  const manager = new LoadingManager()
  manager.setURLModifier((url) => {
    requireValid(url.startsWith('data:'))
    return url
  })
  let failed = false
  manager.onError = () => {
    failed = true
  }
  const { scene } = await new GLTFLoader(manager).parseAsync(doc, '')
  requireValid(!failed)
  const pieces = {}
  for (const name of segments) {
    const part = scene.getObjectByName(name)
    requireValid(
      part?.isMesh && !part.isSkinnedMesh && !part.children.length && !Array.isArray(part.material),
    )
    const position = part.geometry.getAttribute('position')
    for (let i = 0; i < position.count; i++) {
      requireValid(
        Number.isFinite(position.getX(i)) &&
          Number.isFinite(position.getY(i)) &&
          Number.isFinite(position.getZ(i)),
      )
    }
    pieces[name] = part
  }
  return pieces
}

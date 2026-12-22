import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadPuppet, segments } from '../src/import.js'
import { buildActor } from '../src/puppet.js'
import { Scene } from 'three'
// Three's file loader emits this browser event even for embedded buffers.
globalThis.ProgressEvent ??= Event

function fixture(names) {
  const bytes = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])
  const gltf = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: names.map((_, i) => i) }],
    nodes: names.map((name, i) => ({ mesh: i, name })),
    meshes: names.map(() => ({ primitives: [{ attributes: { POSITION: 0 } }] })),
    buffers: [
      {
        byteLength: bytes.byteLength,
        uri: 'data:application/octet-stream;base64,' + Buffer.from(bytes.buffer).toString('base64'),
      },
    ],
    bufferViews: [{ buffer: 0, byteLength: bytes.byteLength }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
    ],
  }
  return new Blob([JSON.stringify(gltf)])
}
test('self-contained segmented glTF loads and refuses missing joints', async () => {
  const parts = await loadPuppet(fixture(segments))
  const scene = new Scene()
  const actor = buildActor(scene, 'Imported', parts)
  assert.ok(segments.every((name) => actor.root.getObjectByName(name)))
  actor.dispose()
  await assert.rejects(loadPuppet(fixture(segments.slice(1))), /Head/)
})
test('rejects unsupported inputs before any external load', async () => {
  for (const mutate of [
    (d) => (d.buffers[0].uri = 'https://example.invalid/model.bin'),
    (d) => (d.images = [{ uri: 'blob:local' }]),
    (d) => (d.nodes[0].children = [0]),
    (d) => (d.accessors[0].count = 9000000),
    (d) => (d.nodes[4].scale = [1, 1]),
    (d) => (d.images = [{ uri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAEAAAAAABA' }]),
    (d) => {
      d.accessors.push({ bufferView: 0, count: 12, type: 'SCALAR', componentType: 5123 })
      d.meshes[0].primitives[0].indices = 1
    },
    (d) => (d.animations = [{}]),
    (d) => (d.images = [{ uri: 'data:image/png;base64,AAAA' }]),
    (d) => (d.meshes[0].primitives[0].targets = [{}]),
    (d) => d.nodes.push(...Array(80).fill({})),
  ]) {
    const d = JSON.parse(await fixture(segments).text())
    mutate(d)
    await assert.rejects(loadPuppet(new Blob([JSON.stringify(d)])))
  }
  await assert.rejects(loadPuppet(new Blob(['glTF'])))
  await assert.rejects(loadPuppet(new Blob([new Uint8Array(13 * 1024 * 1024)])))
})
test('binary GLB validates length and loads a local BIN chunk', async () => {
  const d = JSON.parse(await fixture(segments).text())
  const bin = Buffer.from(d.buffers[0].uri.split(',')[1], 'base64')
  delete d.buffers[0].uri
  const json = JSON.stringify(d)
  const padded = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4))
  const words = (...values) => Buffer.from(new Uint32Array(values).buffer)
  const bytes = Buffer.concat([
    words(0x46546c67, 2, 28 + padded.length + bin.length, padded.length, 0x4e4f534a),
    padded,
    words(bin.length, 0x004e4942),
    bin,
  ])
  assert.ok((await loadPuppet(new Blob([bytes]))).Torso.isMesh)
  await assert.rejects(loadPuppet(new Blob([bytes.subarray(0, -1)])))
})

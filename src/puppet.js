import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import {
  characters,
  jesterHands,
  sampleCascade,
  sampleGuitarGesture,
  sampleJesterInteraction,
} from './performance.js'
import { poseRig, solve } from './rig.js'
import { clamp } from './tracking.js'

const V = T.Vector3
const surface = (color, roughness = 0.55, metalness = 0) =>
  new T.MeshStandardMaterial({ color, roughness, metalness })
const skin = surface(0xffc298),
  hair = surface(0x191419, 0.38),
  black = surface(0x0d0c10, 0.32)
const leather = surface(0x201f28, 0.41),
  denim = surface(0x23222c, 0.78),
  cuff = surface(0x4c463f)
const white = surface(0xfffaf6),
  red = surface(0xe51d30, 0.39),
  silver = surface(0xdddddf, 0.24, 0.38)
const glass = surface(0x090910, 0.19),
  shine = surface(0x5c6473, 0.22)
const sphere = new T.SphereGeometry(1, 32, 20)

function group(parent) {
  const g = new T.Group()
  parent.add(g)
  return g
}
function mesh(parent, geo, mat, x = 0, y = 0, z = 0) {
  const m = new T.Mesh(geo, mat)
  m.position.set(x, y, z)
  m.castShadow = m.receiveShadow = true
  parent.add(m)
  return m
}
function oval(parent, mat, x, y, z, w, h, d) {
  const m = mesh(parent, sphere, mat, x, y, z)
  m.scale.set(w, h, d)
  return m
}
function box(parent, mat, x, y, z, w, h, d, r) {
  return mesh(parent, new RoundedBoxGeometry(w, h, d, 5, r), mat, x, y, z)
}
function line(parent, mat, r, points) {
  const path = new T.CatmullRomCurve3(points.map((p) => new V(...p)))
  return mesh(parent, new T.TubeGeometry(path, 20, r, 10, false), mat)
}

// Sweep a tapered lock from the hairline out to a curled tip.
function lock(parent, points, radius) {
  const path = new T.CatmullRomCurve3(points.map((p) => new V(...p)))
  const geo = new T.TubeGeometry(path, 32, radius, 20, false)
  const positions = geo.attributes.position
  for (let i = 0; i <= 32; i++) {
    const center = path.getPointAt(i / 32)
    const taper = Math.pow(Math.sin((Math.PI * i) / 32), 0.55) * (1.35 - (0.85 * i) / 32)
    for (let j = 0; j <= 20; j++) {
      const k = i * 21 + j
      const p = new V().fromBufferAttribute(positions, k).sub(center).multiplyScalar(taper).add(center)
      positions.setXYZ(k, p.x, p.y, p.z)
    }
  }
  geo.computeVertexNormals()
  mesh(parent, geo, hair)
}

function makeHead(root) {
  const head = group(root)
  box(head, skin, 0, -0.08, 0, 1.94, 1.78, 1.65, 0.73)
  oval(head, hair, 0, 0.44, -0.24, 1.17, 0.91, 0.99)
  oval(head, hair, 0, 0.83, 0.05, 1.1, 0.56, 0.84)
  for (const s of [-1, 1]) {
    oval(head, skin, s * 1.01, -0.4, 0.04, 0.27, 0.31, 0.19)
    oval(head, surface(0xe99168), s * 1.095, -0.405, 0.2, 0.103, 0.145, 0.035)
    oval(head, hair, s * 0.95, 0.23, 0.02, 0.21, 0.62, 0.5).rotation.z = s * 0.13
    line(head, hair, 0.053, [
      [s * 0.27, 0.31, 0.807],
      [s * 0.46, 0.345, 0.79],
      [s * 0.67, 0.275, 0.68],
    ])
    const lens = group(head)
    lens.position.set(s * 0.47, -0.045, 0.81)
    lens.rotation.y = s * 0.24
    lens.rotation.z = s * 0.06
    for (const [mat, w, h, z] of [
      [black, 0.91, 0.627, 0],
      [glass, 0.812, 0.524, 0.08],
    ]) {
      const piece = box(lens, mat, 0, 0, z, w, h, 0.55, 0.22)
      piece.scale.z = 0.27
      const pos = piece.geometry.attributes.position
      for (let i = 0; i < pos.count; i++) {
        pos.setX(i, pos.getX(i) * (1 + pos.getY(i) * 0.23))
      }
    }
    for (const [x, w] of [
      [0.11, 0.13],
      [0.23, 0.045],
    ]) {
      box(lens, shine, x, 0.071, 0.155, w, 0.243, 0.009, 0.004).rotation.z = 0.32
    }
    oval(lens, silver, 0.39 * s, 0.222, 0.087, 0.032, 0.021, 0.011)
    line(head, black, 0.052, [
      [s * 0.89, 0.16, 0.75],
      [s * 1.012, 0.112, 0.51],
      [s * 1.07, -0.19, 0.08],
    ])
  }
  line(head, black, 0.064, [
    [-0.1, 0.102, 0.888],
    [0, 0.117, 0.894],
    [0.1, 0.102, 0.888],
  ])
  oval(head, skin, 0, -0.261, 0.868, 0.105, 0.091, 0.113)
  line(head, black, 0.025, [
    [-0.194, -0.433, 0.787],
    [-0.09, -0.5, 0.78],
    [0.067, -0.507, 0.78],
    [0.196, -0.43, 0.789],
  ])
  lock(
    head,
    [
      [0.36, 0.52, 0.5],
      [0.12, 0.94, 0.72],
      [-0.48, 0.78, 0.71],
      [-0.97, 0.7, 0.52],
      [-1.18, 0.96, 0.37],
    ],
    0.274,
  )
  lock(
    head,
    [
      [0.68, 0.66, 0.31],
      [0.41, 1.07, 0.53],
      [-0.1, 1.09, 0.85],
      [-0.66, 1.05, 0.74],
      [-0.86, 1.35, 0.53],
    ],
    0.31,
  )
  lock(
    head,
    [
      [0.32, 0.78, 0.67],
      [0.53, 1.24, 0.25],
      [0.02, 1.41, 0.15],
      [-0.36, 1.31, 0.3],
      [-0.5, 1.52, 0.22],
    ],
    0.255,
  )
  lock(
    head,
    [
      [0.51, 0.72, 0.5],
      [0.86, 1.014, 0.27],
      [1.116, 0.69, 0.04],
      [1.06, 0.24, 0.15],
    ],
    0.25,
  )
  lock(
    head,
    [
      [-0.48, 0.71, 0.49],
      [-0.86, 0.49, 0.48],
      [-1.16, 0.56, 0.24],
      [-1.23, 0.78, 0.14],
    ],
    0.18,
  )
  return head
}

function jacket(root) {
  const body = group(root)
  oval(body, denim, 0, -0.59, 0, 0.68, 0.34, 0.41)
  box(body, white, 0, 0, 0, 1.36, 1.4, 0.93, 0.41)
  oval(body, skin, 0, 0.72, 0, 0.31, 0.35, 0.32)
  for (const s of [-1, 1]) {
    box(body, leather, s * 0.53, 0.015, 0, 0.53, 1.45, 1.04, 0.21).rotation.z = s * 0.04
    box(body, black, s * 0.53, -0.59, 0.02, 0.51, 0.145, 1.01, 0.072)
    box(body, leather, s * 0.49, 0.36, 0.51, 0.32, 0.639, 0.095, 0.045).rotation.z = s * 0.52
    box(body, leather, s * 0.56, 0.575, 0.495, 0.42, 0.24, 0.128, 0.055).rotation.z = -s * 0.18
    line(body, silver, 0.018, [
      [s * 0.405, 0.23, 0.555],
      [s * 0.299, -0.104, 0.52],
      [s * 0.28, -0.618, 0.45],
    ])
    line(body, silver, 0.024, [
      [s * 0.55, -0.25, 0.526],
      [s * 0.687, -0.453, 0.485],
    ])
    for (const [x, y] of [
      [0.61, 0.595],
      [0.48, 0.32],
    ])
      oval(body, silver, s * x, y, 0.57, 0.047, 0.047, 0.024)
  }
  box(body, silver, 0.28, -0.595, 0.514, 0.08, 0.176, 0.06, 0.021)
  return body
}

const gold = surface(0xffbf34, 0.39, 0.28),
  wood = surface(0xb96736),
  rose = surface(0xe72f51)
const jade = surface(0x008883),
  indigo = surface(0x5630ae),
  sky = surface(0x2da6d9),
  varnish = surface(0xe89951)
const costumes = {
  Kathputli: [rose, jade, gold, wood],
  'Folk Dancer': [jade, rose, gold, varnish],
  Jester: [indigo, sky, rose, skin],
  Robot: [sky, silver, black, silver],
  Guitarist: [surface(0x2a617b), denim, wood, skin],
}

function acoustic(body) {
  const g = group(body)
  g.position.set(-0.49, -0.416, 0.867)
  g.rotation.z = 0.22
  g.scale.x = 1 / characters.Guitarist.width
  const spruce = surface(0xffb64e),
    binding = surface(0x562418),
    strings = surface(0xf5ddad)
  for (const [x, r] of [
    [-0.235, 0.665],
    [0.41, 0.5],
  ]) {
    oval(g, binding, x, 0, 0, r, r * 1.19, 0.26)
    oval(g, spruce, x, 0, 0.118, r * 0.961, r * 1.12, 0.186)
  }
  box(g, wood, 1.483, 0, 0.196, 1.56, 0.27, 0.166, 0.046)
  box(g, binding, 1.475, 0, 0.26, 1.57, 0.21, 0.076, 0.023)
  box(g, wood, 2.396, 0, 0.229, 0.43, 0.354, 0.13, 0.052)
  for (let j = 0; j < 3; j++)
    for (const side of [-1, 1])
      oval(g, silver, 2.257 + 0.13 * j, 0.187 * side, 0.235, 0.045, 0.062, 0.043)
  for (let j = 0; j < 10; j++) box(g, silver, 0.81 + j * 0.143, 0, 0.304, 0.013, 0.201, 0.014, 0.005)
  oval(g, binding, 0.176, 0, 0.3, 0.256, 0.256, 0.024)
  oval(g, gold, 0.176, 0, 0.317, 0.219, 0.219, 0.017)
  oval(g, black, 0.176, 0, 0.333, 0.195, 0.195, 0.015)
  box(g, binding, -0.47, 0, 0.312, 0.136, 0.47, 0.087, 0.034)
  for (let i = 0; i < 6; i++) box(g, strings, 0.9, (i - 2.5) * 0.035, 0.359, 2.72, 0.01, 0.014, 0.004)
}
function costume(root, name) {
  const [coat, pants, trim, face] = costumes[name]
  const body = group(root),
    head = group(root),
    fabric = group(body)
  const folk = name === 'Kathputli' || name === 'Folk Dancer'
  const dancer = name === 'Folk Dancer'
  const machine = name === 'Robot'
  const jester = name === 'Jester'
  const cylinder = (g, m, top, bottom, height, y) =>
    mesh(g, new T.CylinderGeometry(top, bottom, height, 32), m, 0, y, 0)
  const ring = (g, m, r, y, size = 0.047) => {
    mesh(g, new T.TorusGeometry(r, size, 8, 40), m, 0, y, 0).rotation.x = Math.PI / 2
  }
  box(body, coat, 0, 0, 0, 1.45, 1.55, 0.98, machine ? 0.16 : 0.39)
  oval(body, face, 0, 0.72, 0, 0.31, 0.36, 0.32)
  box(body, trim, 0, -0.47, 0, 1.49, 0.165, 1, 0.08)
  for (let i = 0; i < 3; i++) oval(body, gold, 0, 0.38 - i * 0.29, 0.507, 0.055, 0.055, 0.035)
  if (machine) {
    box(head, silver, 0, 0.08, 0, 2.45, 1.94, 1.65, 0.41)
    box(head, black, 0, 0.09, 0.76, 2.17, 1.43, 0.44, 0.21)
    cylinder(head, black, 0.04, 0.04, 0.36, 1.2)
    oval(head, rose, 0, 1.39, 0, 0.16, 0.16, 0.16)
    for (const s of [-1, 1]) {
      box(head, sky, s * 1.22, 0.02, 0, 0.33, 0.77, 0.82, 0.14)
      box(head, new T.MeshBasicMaterial({ color: 0x5afffc }), s * 0.46, 0.2, 1, 0.23, 0.47, 0.06, 0.03)
    }
    line(head, sky, 0.043, [
      [-0.27, -0.23, 1],
      [0, -0.35, 1],
      [0.27, -0.23, 1],
    ])
    box(body, black, 0, 0.1, 0.52, 0.91, 0.58, 0.09, 0.045)
    for (let i = -1; i <= 1; i++)
      box(body, [rose, gold, jade][i + 1], i * 0.23, 0.1, 0.58, 0.105, 0.32, 0.06, 0.03)
  } else {
    box(head, face, 0, -0.06, 0, 1.96, 1.9, 1.68, 0.8)
    oval(head, hair, 0, 0.43, -0.33, 1.1, 1.01, 0.97)
    for (const s of [-1, 1]) {
      oval(head, face, s * 1.01, -0.26, 0, 0.21, 0.29, 0.18)
      oval(head, white, s * 0.405, 0.016, 0.797, 0.243, jester ? 0.331 : 0.163, 0.078).rotation.z =
        s * 0.14
      oval(head, black, s * 0.394, 0.016, 0.86, 0.118, 0.151, 0.053)
      oval(head, white, s * 0.394 - 0.035, 0.067, 0.91, 0.034, 0.04, 0.017)
      line(head, black, 0.036, [
        [s * 0.19, 0.267, 0.85],
        [s * 0.39, 0.352, 0.8],
        [s * 0.672, 0.291, 0.692],
      ])
      oval(head, rose, s * 0.604, -0.258, 0.742, 0.131, 0.055, 0.039)
      if (folk) {
        oval(head, gold, s * 1.055, -0.517, 0.124, 0.105, 0.177, 0.084)
        if (!dancer)
          line(head, black, 0.07, [
            [0, -0.3, 0.88],
            [s * 0.365, -0.39, 0.839],
            [s * 0.662, -0.192, 0.77],
          ])
      }
    }
    oval(
      head,
      jester ? rose : face,
      0,
      -0.173,
      0.853,
      jester ? 0.244 : 0.105,
      jester ? 0.214 : 0.149,
      0.157,
    )
    line(head, folk ? rose : black, 0.037, [
      [-0.243, -0.459, 0.794],
      [0, -0.55, 0.804],
      [0.243, -0.459, 0.794],
    ])
    if (folk) {
      if (dancer) {
        oval(head, hair, 0, 1.02, -0.36, 0.637, 0.54, 0.64)
        ring(head, gold, 0.597, 1.13)
        for (let i = -3; i <= 3; i++) oval(head, rose, i * 0.14, 1.146, 0.402, 0.104, 0.119, 0.12)
        oval(head, rose, 0, 0.329, 0.837, 0.067, 0.093, 0.05)
      } else {
        oval(head, rose, 0, 0.914, -0.04, 1.18, 0.604, 1.09)
        for (let i = 0; i < 3; i++)
          mesh(
            head,
            new T.TorusGeometry(1.01 - i * 0.05, 0.142, 12, 38),
            i === 1 ? gold : rose,
            0,
            0.686 + i * 0.166,
            0,
          ).rotation.set(1.57, 0.17, i * 0.2)
        oval(head, jade, 0, 0.85, 1.108, 0.16, 0.214, 0.084)
        line(head, gold, 0.066, [
          [0, 1.28, 0],
          [0.159, 1.54, 0],
          [0.441, 1.56, 0],
        ])
      }
      for (let i = -5; i <= 5; i++) {
        const a = i * 0.25
        oval(
          head,
          gold,
          Math.sin(a) * 1.02,
          0.555 + Math.abs(a) * 0.165,
          Math.cos(a) * 1.01,
          0.073,
          0.086,
          0.073,
        )
        oval(body, gold, 0.66 * Math.sin(a), 0.18 + 0.27 * Math.abs(a), 0.536, 0.079, 0.079, 0.068)
      }
      fabric.position.y = -0.405
      fabric.scale.z = 0.78
      cylinder(fabric, pants, 0.696, dancer ? 1.26 : 1.06, 1.06, -0.53)
      ring(fabric, gold, dancer ? 1.24 : 1.04, -1, 0.071)
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8
        const r = dancer ? 1.118 : 0.994
        box(
          fabric,
          i % 2 ? coat : gold,
          r * Math.sin(a),
          -0.744,
          r * Math.cos(a),
          0.177,
          0.179,
          0.177,
          0.028,
        ).rotation.z = 0.785
      }
    } else if (jester) {
      for (const s of [-1, 1]) {
        line(head, s < 0 ? indigo : rose, 0.273, [
          [0, 0.88, 0],
          [s * 0.621, 1.19, 0],
          [s * 1.13, 0.858, 0],
        ])
        oval(head, gold, s * 1.17, 0.786, 0.08, 0.215, 0.215, 0.215)
        box(body, gold, s * 0.176, 0.43, 0.563, 0.402, 0.32, 0.14, 0.065).rotation.z = s * 0.44
      }
      ring(head, sky, 0.975, 0.667, 0.133)
    } else {
      acoustic(body)
      oval(head, wood, 0, 0.928, 0, 1.042, 0.533, 0.936)
      cylinder(head, black, 1.02, 1.056, 0.192, 0.793)
      oval(head, wood, 0, 0.667, 0, 1.394, 0.104, 1.162)
      box(body, wood, 0, 0.095, 0.564, 0.171, 1.792, 0.1, 0.04).rotation.z = -0.71
    }
  }
  return { body, head, fabric }
}

function makeLimb(root, i, name, parts) {
  const [coat, pants, trim, hand] = costumes[name] || [leather, denim, red, skin]
  const arm = i === 0 || i === 4,
    s = i < 2 ? -1 : 1
  const material = arm ? coat : pants
  const r = arm ? 0.255 : 0.293
  const upper = group(root),
    tip = group(root)
  const lower = group(root)
  if (parts) {
    const side = s < 0 ? 'Left' : 'Right'
    upper.add(parts[side + (arm ? 'UpperArm' : 'Thigh')].clone())
    lower.add(parts[side + (arm ? 'Forearm' : 'Shin')].clone())
    tip.add(parts[side + (arm ? 'Hand' : 'Foot')].clone())
  } else {
    mesh(upper, new T.CapsuleGeometry(r, 0.95, 8, 24), material)
    if (costumes[name]) oval(lower, hand, 0, -0.47, 0, r + 0.034, r + 0.034, r + 0.034)
    mesh(lower, new T.CapsuleGeometry(r, 0.82, 8, 24), material)
    mesh(
      lower,
      new T.CylinderGeometry(r + 0.027, r + 0.027, 0.205, 32),
      costumes[name] ? trim : arm ? black : cuff,
      0,
      0.16,
      0,
    )
    mesh(
      lower,
      new T.CylinderGeometry(r + 0.03, r + 0.03, 0.041, 32),
      arm ? leather : denim,
      0,
      0.072,
      0,
    )

    if (arm) {
      oval(tip, hand, 0, 0, 0, 0.392, 0.308, 0.275)
      oval(tip, hand, -s * 0.092, 0.181, 0.146, 0.135, 0.204, 0.141).rotation.z = s * 0.59
    } else {
      box(tip, trim, 0, 0.01, 0, 1.03, 0.53, 0.73, 0.23)
      box(tip, white, 0, -0.221, 0.013, 1.079, 0.5, 0.749, 0.23).scale.y = 0.36
      box(tip, trim, -s * 0.137, 0.178, 0, 0.556, 0.336, 0.664, 0.142)
      for (let j = 0; j < 3; j++) {
        const x = s * (0.05 + j * 0.108),
          y = 0.362 - j * 0.036
        line(tip, white, 0.031, [
          [x, y, 0.01],
          [x, y - 0.045, 0.222],
          [x + s * 0.045, y - 0.202, 0.36],
        ])
      }
      line(tip, white, 0.018, [
        [-s * 0.36, -0.058, 0.354],
        [-s * 0.19, 0.023, 0.365],
        [s * 0.026, -0.064, 0.364],
      ])
    }
  }
  const up = new V(0, 1, 0),
    direction = new V(),
    pin = new V()
  return ({ start, joint, end }, move) => {
    upper.position.lerpVectors(start, joint, 0.5)
    lower.position.lerpVectors(joint, end, 0.5)
    upper.quaternion.setFromUnitVectors(up, direction.subVectors(joint, start).normalize())
    lower.quaternion.setFromUnitVectors(up, direction.subVectors(end, joint).normalize())
    tip.position.copy(end)
    if (!arm) tip.position.x += s * 0.11
    tip.rotation.set(
      arm ? 0.08 : 0.35,
      s * -0.54,
      arm ? s * 0.17 + move.y * s * 0.43 : (s < 0 ? -0.48 : -0.14) + move.x * 0.38,
    )
    return tip.localToWorld(pin.set(s * 0.05, arm ? 0.14 : 0.19, 0.26))
  }
}

export function buildActor(scene, name, parts) {
  const root = group(scene)
  const profile = characters[name] || characters['Street Star']
  const { body, head, fabric } = parts
    ? { body: group(root), head: group(root) }
    : costumes[name]
      ? costume(root, name)
      : { body: jacket(root), head: makeHead(root) }
  if (parts) {
    body.add(parts.Torso.clone())
    head.add(parts.Head.clone())
  }
  head.scale.setScalar(profile.head)
  body.scale.x = profile.width
  const limbs = [0, 1, 3, 4].map((i) => [i, makeLimb(root, i, name, parts)])

  const balls =
    name === 'Jester'
      ? [red, gold, sky].map((mat, i) => {
          const ball = oval(root, mat, 0, 0, 0, 0.22, 0.22, 0.22)
          ball.name = 'juggle-ball-' + i
          // Distinguish the juggling props from the fixed hat bells and nose.
          const band = mesh(ball, new T.TorusGeometry(0.99, 0.055, 8, 32), white)
          band.rotation.set(1.05, 0.3 * (i - 1), 0)
          ball.visible = false
          return ball
        })
      : []
  const materials = new Map()
  root.traverse((obj) => {
    if (!obj.isMesh) return
    if (!materials.has(obj.material)) materials.set(obj.material, obj.material.clone())
    obj.material = materials.get(obj.material)
  })
  const ends = [],
    crown = new V()
  const attachment =
    name === 'Robot' ? new V(0, 1.39, 0) : new V(0.09, name === 'Jester' ? 1.07 : 1.435, 0.42)
  let opacity = 1
  function update({
    frame,
    motion,
    preview,
    dynamics,
    alpha,
    guitar,
    specialtyTime,
    jesterInteraction,
    jesterLive,
    now,
  }) {
    const { x, y, angle, side, scale } = frame
    alpha *= frame.fit ?? 1
    if (alpha !== opacity) {
      for (const mat of materials.values()) {
        mat.opacity = alpha
        mat.transparent = alpha < 1
      }
      opacity = alpha
    }
    root.position.set(x / 100, y / 100, 0)
    root.rotation.z = angle
    root.scale.set((side * scale) / 100, scale / 100, scale / 100)
    const pose = poseRig(motion, preview, dynamics, characters[name]?.loose === true)
    body.position.copy(pose.origin)
    body.rotation.set(dynamics.nod * 0.45, 0, pose.tilt)
    const cascade =
      balls.length && preview && specialtyTime != null ? sampleCascade(specialtyTime) : null
    const interactive =
      balls.length && jesterLive && jesterInteraction
        ? sampleJesterInteraction(jesterInteraction, now, jesterHands(pose))
        : null
    // Both wrist targets and airborne props share torso-local geometry. Catch
    // targets blend to a fixed destination before the ball arrives.
    const juggling = cascade || interactive
    if (juggling) {
      for (const [index, target] of [
        [0, juggling.hands[0]],
        [4, juggling.hands[1]],
      ]) {
        const point = new V(target.x, target.y, target.z)
          .applyAxisAngle(new V(0, 0, 1), pose.tilt)
          .add(pose.origin)
        pose.limbs[index] = solve(
          pose.limbs[index].start,
          point,
          0.94,
          new V(index === 0 ? -1 : 1, -1, 0),
        )
      }
    }
    if (name === 'Guitarist') {
      const gesture = sampleGuitarGesture(guitar, now)
      const fret = [1.39, 1.22, 1.04, 0.89][['C', 'G', 'Am', 'F'].indexOf(guitar?.chord || 'C')]
      for (const i of [0, 4]) {
        // Let the wrist follow its fingertip in a small playable region while keeping
        // the strumming hand over the strings and the fretting hand near the neck.
        const x = clamp(motion[i].x * 0.14, -0.14, 0.14)
        const y = clamp(motion[i].y * (i === 0 ? 0.17 : 0.1), -0.17, 0.17)
        const point =
          i === 0
            ? new V(-0.48 + x + gesture.pickX, -0.4 + y + gesture.pickY, 1.43 + gesture.pickZ)
            : new V(
                fret + x + gesture.fretX,
                -0.06 + y + 0.2 * (fret - 1.1) + gesture.fretY,
                1.35 + gesture.fretZ,
              )
        point.applyQuaternion(body.quaternion).add(pose.origin)
        pose.limbs[i] = solve(pose.limbs[i].start, point, 0.94, new V(i === 0 ? -1 : 1, -1, 0))
      }
    }
    if (fabric) fabric.rotation.z = dynamics.wobble - dynamics.sway * 0.5
    head.position.copy(pose.face)
    head.rotation.set(
      motion[2].y * -0.32 + dynamics.nod,
      0.12 + motion[2].x * 0.45,
      (preview ? 0.15 : 0) - motion[2].x * 0.44 + dynamics.wobble,
    )
    ends[2] = head.localToWorld(crown.copy(attachment))
    for (const [i, move] of limbs) ends[i] = move(pose.limbs[i], motion[i])
    if (balls.length) {
      balls.forEach((ball, i) => {
        const position = juggling?.balls[i]
        ball.visible = !!position
        if (!position) return
        ball.scale.setScalar(interactive ? 0.18 : 0.22)
        ball.position.set(position.x, position.y, position.z)
        ball.position.applyAxisAngle(new V(0, 0, 1), pose.tilt).add(pose.origin)
      })
    }

    for (const pt of ends) pt.multiplyScalar(100)
    return ends
  }
  function dispose() {
    scene.remove(root)
    root.traverse((obj) => {
      if (obj.geometry && obj.geometry !== sphere) obj.geometry.dispose()
    })
    for (const mat of materials.values()) {
      if (parts) for (const val of Object.values(mat)) if (val?.isTexture) val.dispose()
      mat.dispose()
    }
  }
  return { root, update, dispose, name, parts }
}

export function createPuppet(canvas) {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-5, 5, 5, -5, 0.1, 60)
  camera.position.z = 25
  scene.add(new T.HemisphereLight(0xfff8ff, 0xffe8df, 1.75))
  function light(color, power, x, y, z) {
    const lamp = new T.DirectionalLight(color, power)
    lamp.position.set(x, y, z)
    scene.add(lamp)
    return lamp
  }
  const key = light(0xfff4e6, 2.16, 10, 11, 6)
  key.castShadow = true
  key.target.position.set(5, 4, 0)
  scene.add(key.target)
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.normalBias = 0.028
  key.shadow.bias = -0.0005
  key.shadow.radius = 4
  light(0xc4dbff, 3.1, -4, 5, -3)
  light(0xffeee3, 2.6, 4, 2, -4)

  const actors = []
  let width, height, ratio
  return (w, h, players, warm, low = false) => {
    const dpr = Math.min(low ? 1 : 1.5, devicePixelRatio)
    key.color.setHex(warm ? 0xffc782 : 0xfff4e6)
    if (width !== w || height !== h || dpr !== ratio) {
      width = w
      height = h
      ratio = dpr
      renderer.setPixelRatio(ratio)
      renderer.setSize(w, h, false)
      camera.left = camera.bottom = 0
      camera.top = h / 100
      camera.right = w / 100
      camera.updateProjectionMatrix()
    }
    key.castShadow = !low && players.length === 1
    while (actors.length > players.length) actors.pop().dispose()
    for (const [i, player] of players.entries()) {
      const parts = player.character === 'Imported' ? player.parts : null
      if (actors[i]?.name !== player.character || actors[i]?.parts !== parts) {
        actors[i]?.dispose()
        actors[i] = buildActor(scene, player.character, parts)
      }
      const actor = actors[i]
      actor.root.visible = !!player.alpha
      if (player.alpha) player.ends = actor.update(player)
    }
    renderer.render(scene, camera)
  }
}

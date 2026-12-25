import { Vector3 } from 'three'
import { clamp } from './tracking.js'
const forward = new Vector3(0, 0, 1)

// Equal-length bones form an isosceles triangle. Project the bend direction
// onto the plane perpendicular to the root-to-target line.
export function solve(start, target, length, pole) {
  const axis = target.clone().sub(start)
  const reach = clamp(axis.length(), 0.32, 2 * length - 0.001)
  if (axis.lengthSq() < 1e-8) axis.set(0, -1, 0)
  axis.normalize()
  const bend = pole.clone().addScaledVector(axis, -pole.dot(axis))
  if (bend.lengthSq() < 1e-8) bend.set(1, 0, 0).cross(axis)
  const end = start.clone().addScaledVector(axis, reach)
  const joint = start
    .clone()
    .lerp(end, 0.5)
    .addScaledVector(bend.normalize(), Math.sqrt(length ** 2 - reach ** 2 / 4))
  return { start, joint, end }
}

// Progressively compress outward reach instead of hitting a hard extension plateau.
// The final IK solve still preserves both bone lengths.
function softSolve(start, target, length, pole, kneeFraction = 0.7) {
  const axis = target.clone().sub(start)
  const distance = axis.length()
  const maximum = 2 * length - 0.001
  const knee = maximum * kneeFraction
  if (distance > knee) {
    const span = maximum - knee
    const reach = knee + span * (1 - Math.exp(-(distance - knee) / span))
    target = start.clone().addScaledVector(axis, reach / distance)
  }
  return solve(start, target, length, pole)
}

// Push a point outside a capsule segment [a, b] with minimum clearance radius.
function pushOutOfCapsule(point, a, b, radius) {
  const ab = b.clone().sub(a)
  const lenSq = ab.lengthSq()
  const t = lenSq > 1e-8 ? clamp(point.clone().sub(a).dot(ab) / lenSq, 0, 1) : 0
  const closest = a.clone().addScaledVector(ab, t)
  const delta = point.clone().sub(closest)
  const dist = delta.length()
  if (dist < radius) {
    if (dist < 1e-6) delta.set(0, 0, 1)
    else delta.divideScalar(dist)
    // Bias repulsion slightly forward (+Z) so limbs slide in front of the chest/skirt.
    if (delta.z < 0.15) {
      delta.z = 0.28
      delta.normalize()
    }
    point.copy(closest).addScaledVector(delta, radius)
  }
  return point
}

// Rotate a solved elbow/knee joint around the start->end chord if it clips the
// torso capsule. Rotating around the chord preserves both bone lengths identically.
function deClipJoint(limb, torsoBottom, torsoTop, minRadius) {
  const { start, joint, end } = limb
  const ab = torsoTop.clone().sub(torsoBottom)
  const lenSq = ab.lengthSq()
  const checkDist = (pt) => {
    const t = lenSq > 1e-8 ? clamp(pt.clone().sub(torsoBottom).dot(ab) / lenSq, 0, 1) : 0
    return pt.distanceTo(torsoBottom.clone().addScaledVector(ab, t))
  }
  if (checkDist(joint) >= minRadius) return limb
  const chord = end.clone().sub(start)
  if (chord.lengthSq() < 1e-8) return limb
  chord.normalize()
  const mid = start.clone().lerp(end, 0.5)
  const radial = joint.clone().sub(mid)
  let best = joint
  let bestClearance = checkDist(joint)
  for (const angle of [0.35, -0.35, 0.7, -0.7, 1.05, -1.05]) {
    const candidate = mid.clone().add(radial.clone().applyAxisAngle(chord, angle))
    if (candidate.z < joint.z - 0.15) continue
    const clearance = checkDist(candidate)
    if (clearance > bestClearance) {
      bestClearance = clearance
      best = candidate
    }
    if (bestClearance >= minRadius) break
  }
  return { start, joint: best, end }
}

function separatePair(a, b, minDistance) {
  const delta = b.clone().sub(a)
  const dist = delta.length()
  if (dist >= minDistance) return
  if (dist < 1e-6) delta.set(1, 0, 0.25).normalize()
  else delta.divideScalar(dist)
  const push = (minDistance - dist) * 0.5
  a.addScaledVector(delta, -push)
  b.addScaledVector(delta, push)
}

export function poseRig(motion, preview, dynamics = {}, loose = false) {
  const {
    sway = 0,
    bob = 0,
    yaw = 0,
    pitch3d = 0,
    zOffset = 0,
    crouch = 0,
    floorRigY = null,
    jointLag = null,
    antiClip = false,
    hasGuitar = false,
  } = dynamics
  const head = motion[2]
  const tilt = (preview ? -0.14 : 0) - head.x * 0.12 - sway
  const crouchDrop = clamp(crouch, 0, 1) * 0.68
  const origin = new Vector3(sway, -0.15 + bob - crouchDrop, zOffset)
  const use3d = antiClip || yaw !== 0 || pitch3d !== 0
  function anchor(x, y, z = 0) {
    const v = new Vector3(x, y, z)
    if (use3d) {
      if (yaw) v.applyAxisAngle(new Vector3(0, 1, 0), yaw)
      if (pitch3d) v.applyAxisAngle(new Vector3(1, 0, 0), pitch3d * 0.45)
    }
    return v.applyAxisAngle(forward, tilt).add(origin)
  }
  const face = anchor(0.35 * head.x, 1.72 + 0.24 * head.y, 0.17)
  const torsoBottom = anchor(0, -0.58, 0)
  const torsoTop = anchor(0, 0.56, 0)
  const knee = loose ? 0.82 : 0.7
  const palms = {}
  const shoes = {}
  const planted = { [-1]: 0, [1]: 0 }
  const soleHeight = 0.34

  for (const s of [-1, 1]) {
    const hand = s < 0 ? 0 : 4,
      foot = s < 0 ? 1 : 3
    const h = motion[hand],
      f = motion[foot]
    const shoulderZShift = use3d ? -s * Math.sin(yaw) * 0.22 : 0
    palms[hand] = new Vector3(
      s * Math.max(0.15, (loose ? 1.9 : 2.22) + s * h.x * 2.4),
      (preview ? 0.24 : 0.5) + h.y * 2.8 - crouchDrop * 0.35,
      0.25 + zOffset + shoulderZShift,
    )
    let shoeY = Math.min(-0.93, (preview && s < 0 ? -1.75 : loose ? -2.18 : -2.38) + f.y * 2.5)
    let shoeX = s * Math.max(0.17, (preview && s < 0 ? 1.56 : 1.04) + s * f.x * 2.1)
    let shoeZ = 0.15 + zOffset + shoulderZShift * 0.5
    if (Number.isFinite(floorRigY)) {
      const minAnkleY = floorRigY + soleHeight
      if (shoeY < minAnkleY) {
        const compression = clamp((minAnkleY - shoeY) / 1.15, 0, 1)
        planted[s] = compression
        shoeY = minAnkleY
        // Planted feet widen slightly and step forward so knees buckle naturally.
        shoeX += s * compression * 0.16
        shoeZ += compression * 0.14
      }
    }
    shoes[foot] = new Vector3(shoeX, shoeY, shoeZ)
  }

  if (antiClip) {
    for (const hand of [0, 4]) {
      pushOutOfCapsule(palms[hand], torsoBottom, torsoTop, hasGuitar ? 0.88 : 0.78)
      pushOutOfCapsule(palms[hand], face, face, 0.94)
      if (hasGuitar && palms[hand].y < 0.45 && palms[hand].y > -1.05 && Math.abs(palms[hand].x) < 1.25) {
        palms[hand].z = Math.max(palms[hand].z, origin.z + 0.82)
      }
    }
    separatePair(palms[0], palms[4], 0.52)
    separatePair(shoes[1], shoes[3], 0.58)
  }

  const limbs = []
  for (const s of [-1, 1]) {
    const hand = s < 0 ? 0 : 4,
      foot = s < 0 ? 1 : 3
    const armLag = jointLag?.[s < 0 ? 0 : 3]
    const legLag = jointLag?.[s < 0 ? 1 : 2]
    const armPole = new Vector3(
      s * 0.2 + (armLag?.x || 0),
      -0.65 + (armLag?.y || 0),
      -1 + (armLag?.z || 0),
    )
    const buckle = Math.max(planted[s], crouch)
    const legPole = new Vector3(
      s * (0.95 + buckle * 0.25) + (legLag?.x || 0),
      0.65 + buckle * 0.22 + (legLag?.y || 0),
      1 + buckle * 0.55 + (legLag?.z || 0),
    )
    let solvedArm = softSolve(anchor(s * 0.55, 0.47), palms[hand], 0.94, armPole, knee)
    let solvedLeg = softSolve(anchor(s * 0.34, -0.67), shoes[foot], 0.97, legPole, knee)
    if (antiClip) {
      solvedArm = deClipJoint(solvedArm, torsoBottom, torsoTop, 0.68)
      solvedLeg = deClipJoint(solvedLeg, torsoBottom, torsoTop, 0.62)
    }
    limbs[hand] = solvedArm
    limbs[foot] = solvedLeg
  }
  return { origin, tilt, yaw, pitch3d, limbs, face, planted }
}

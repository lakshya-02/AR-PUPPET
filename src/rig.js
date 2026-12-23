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

export function poseRig(motion, preview, { sway = 0, bob = 0 } = {}, loose = false) {
  const head = motion[2]
  const tilt = (preview ? -0.14 : 0) - head.x * 0.12 - sway
  const origin = new Vector3(sway, -0.15 + bob, 0)
  function anchor(x, y, z = 0) {
    return new Vector3(x, y, z).applyAxisAngle(forward, tilt).add(origin)
  }
  const limbs = []
  // Ordinary dolls start with more bend and use more of the available reach
  // before the soft limit, rather than fighting a nearly straight limb.
  const knee = loose ? 0.82 : 0.7
  for (const s of [-1, 1]) {
    const hand = s < 0 ? 0 : 4,
      foot = s < 0 ? 1 : 3
    const h = motion[hand],
      f = motion[foot]
    const palm = new Vector3(
      s * Math.max(0.15, (loose ? 1.9 : 2.22) + s * h.x * 2.4),
      (preview ? 0.24 : 0.5) + h.y * 2.8,
      0.25,
    )
    const shoe = new Vector3(
      s * Math.max(0.17, (preview && s < 0 ? 1.56 : 1.04) + s * f.x * 2.1),
      Math.min(-0.93, (preview && s < 0 ? -1.75 : loose ? -2.18 : -2.38) + f.y * 2.5),
      0.15,
    )
    limbs[hand] = softSolve(anchor(s * 0.55, 0.47), palm, 0.94, new Vector3(s * 0.2, -0.65, -1), knee)
    limbs[foot] = softSolve(anchor(s * 0.34, -0.67), shoe, 0.97, new Vector3(s * 0.95, 0.65, 1), knee)
  }
  const face = anchor(0.35 * head.x, 1.72 + 0.24 * head.y, 0.17)
  return { origin, tilt, limbs, face }
}

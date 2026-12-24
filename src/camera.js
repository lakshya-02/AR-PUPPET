const opposite = (side) => (side === 'user' ? 'environment' : 'user')
function direction(info) {
  if (info.facingMode) return info.facingMode
  if (/front|facetime|selfie|avant|frontal/i.test(info.label)) return 'user'
  if (/back|rear|environment|arrière|trasera|rück/i.test(info.label)) return 'environment'
}
function preferredInput(devices) {
  const inputs = devices.filter((device) => device.kind === 'videoinput' && device.deviceId)
  const nonPhone = inputs.filter(
    (device) =>
      !/phone|mobile|iphone|ipad|android|continuity|droidcam|epoccam|iriun|camo/i.test(device.label),
  )
  return (
    nonPhone.find((device) => /web.?cam|integrated|built.?in|internal|laptop/i.test(device.label)) ||
    nonPhone[0] ||
    inputs[0]
  )
}
async function inputs(media) {
  if (!media.enumerateDevices) return []
  try {
    return (await media.enumerateDevices()).filter((device) => device.kind === 'videoinput')
  } catch {
    return []
  }
}
export async function openCamera(side, previous, active, restoreId, portrait = false) {
  const media = navigator.mediaDevices
  const devices = previous?.devices || (await inputs(media))
  const known = previous && devices.find((d) => d.deviceId !== previous.id && direction(d) === side)
  const fallback = previous && devices.find((d) => d.deviceId !== previous.id && !direction(d))
  const preferred = preferredInput(devices)
  const choices =
    previous && restoreId
      ? [{ deviceId: { exact: restoreId } }]
      : previous
        ? [
            known && { deviceId: { exact: known.deviceId } },
            { facingMode: { exact: side } },
            fallback && { deviceId: { exact: fallback.deviceId } },
          ]
        : [
            restoreId && { deviceId: { exact: restoreId } },
            portrait && { facingMode: { ideal: side } },
            preferred && { deviceId: { exact: preferred.deviceId } },
            {},
            { facingMode: { exact: side } },
            true,
          ]
  let failure
  for (const choice of choices.filter(Boolean)) {
    if (!active()) return
    let stream
    try {
      stream = await media.getUserMedia({
        audio: false,
        video:
          choice === true
            ? true
            : {
                ...choice,
                width: { ideal: portrait ? 720 : 960 },
                height: { ideal: portrait ? 960 : 720 },
                ...(portrait ? { aspectRatio: { ideal: 0.75 } } : {}),
                frameRate: { ideal: 30 },
              },
      })
      if (!active()) {
        release(stream)
        return
      }
      const track = stream.getVideoTracks()[0]
      if (!track) throw new DOMException('No camera track', 'NotFoundError')
      const settings = track.getSettings?.() || {}
      const id = settings.deviceId || choice.deviceId?.exact
      const actual = direction({ ...settings, label: track.label })
      const selected = restoreId && choice.deviceId?.exact === restoreId
      if (previous && ((id && id === previous.id) || (!selected && actual && actual !== side)))
        throw Error('Camera unchanged')
      return { stream, id, side: actual || side }
    } catch (error) {
      release(stream)
      if (error.name === 'NotAllowedError') throw error
      failure = error
    }
  }
  throw failure
}
export function release(stream) {
  stream?.getTracks().forEach((track) => track.stop())
}
export async function cameras(current) {
  const devices = await navigator.mediaDevices.enumerateDevices?.().catch(() => [])
  current.devices = (devices || []).filter((d) => d.kind === 'videoinput' && d.deviceId)
  current.next = opposite(current.side)
  return (
    current.devices.length > 1 &&
    current.devices.some((d) => d.deviceId !== current.id && direction(d) !== current.side)
  )
}

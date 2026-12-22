const opposite = (side) => (side === 'user' ? 'environment' : 'user')
function direction(info) {
  if (info.facingMode) return info.facingMode
  if (/front|facetime|selfie|avant|frontal/i.test(info.label)) return 'user'
  if (/back|rear|environment|arrière|trasera|rück/i.test(info.label)) return 'environment'
}
export async function openCamera(side, previous, active, restoreId) {
  const media = navigator.mediaDevices
  const known = previous?.devices.find((d) => d.deviceId !== previous.id && direction(d) === side)
  const fallback = previous?.devices.find((d) => d.deviceId !== previous.id && !direction(d))
  const choices = previous
    ? [
        known && { deviceId: { exact: known.deviceId } },
        { facingMode: { exact: side } },
        fallback && { deviceId: { exact: fallback.deviceId } },
      ]
    : [restoreId && { deviceId: { exact: restoreId } }, { facingMode: side }].filter(Boolean)
  let failure
  for (const choice of choices.filter(Boolean)) {
    if (!active()) return
    let stream
    try {
      stream = await media.getUserMedia({
        audio: false,
        video: { ...choice, width: { ideal: 960 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      })
      if (!active()) {
        release(stream)
        return
      }
      const track = stream.getVideoTracks()[0]
      const settings = track.getSettings()
      const id = settings.deviceId || choice.deviceId?.exact
      const actual = direction({ ...settings, label: track.label })
      if (previous && ((id && id === previous.id) || (actual && actual !== side)))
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

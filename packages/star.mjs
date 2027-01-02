// A star alternates tips on the outer circle with valleys on the inner one.
// A valley reaches the edge between adjacent tips at radius cos(π / N).
export function maxTipAngle(count) {
  return Math.floor((180 - 360 / count) * 100) / 100
}

export function starRadius(count, tipAngle) {
  const half = tipAngle * Math.PI / 360
  return Math.sin(half) / Math.sin(half + Math.PI / count)
}

export function tipAngleForRadius(count, radius) {
  const step = Math.PI / count
  const angle = Math.atan2(radius * Math.sin(step), 1 - radius * Math.cos(step)) * 360 / Math.PI
  return Math.max(1, Math.min(maxTipAngle(count), Math.round(angle * 100) / 100))
}

export function changeStarCount(count, tipAngle, next) {
  // Preserve the fraction of the distance from the center to the polygon edge.
  const fraction = starRadius(count, tipAngle) / Math.cos(Math.PI / count)
  return {starPoints:next, tipAngle:tipAngleForRadius(next, fraction * Math.cos(Math.PI / next))}
}

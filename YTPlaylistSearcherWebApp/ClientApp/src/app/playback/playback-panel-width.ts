export function playbackWidth(value: number, max = 720) {
  return Math.round(Math.min(Math.max(380, Math.min(max, 720)), Math.max(380, value)));
}

export function savedPlaybackWidth(value: string | null) {
  return value && /^\d+$/.test(value) && Number.isFinite(Number(value)) ? playbackWidth(Number(value)) : 512;
}

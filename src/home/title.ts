/**
 * A task's name as the board sets it. A name typed all in capitals (the old
 * plaque habit: `NETWORK MAP`) reads as `Network Map`; anything else is shown
 * as typed. The directory and the trail keep the name as typed.
 */
export function boardTitle(title: string): string {
  const t = title.trim()
  if (!t) return '_'
  if (t !== t.toUpperCase() || t === t.toLowerCase()) return t
  return t.toLowerCase().replace(/(^|[\s/(-])\p{L}/gu, (c) => c.toUpperCase())
}

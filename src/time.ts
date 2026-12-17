export const hour = 3600000,
  day = 24 * hour;
export const ist = 5.5 * hour;
export function morning(now: number, at = 8) {
  const candidate = Math.floor((now + ist) / day) * day - ist + at * hour;
  return candidate > now ? candidate : candidate + day;
}

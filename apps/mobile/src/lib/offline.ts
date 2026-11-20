/** The newest moment any of the shown data was loaded (0 = never), for "data from 15:42". */
export function newestUpdate(times: number[]): number {
  return times.reduce((max, t) => (t > max ? t : max), 0);
}

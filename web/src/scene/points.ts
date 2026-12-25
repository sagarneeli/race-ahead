/** The shape of a track, without any 3D code, so that menus can draw maps. */
export type RoadPoint = { x: number; y: number; z: number; heading: number; slope: number; bank: number; width: number; curve: number };

export function readPoints(flat: Float32Array): RoadPoint[] {
  return Array.from({ length: flat.length / 8 }, (_, i) => {
    const [x, y, z, heading, slope, bank, width, curve] = flat.subarray(i * 8, i * 8 + 8);
    return { x, y, z, heading, slope, bank, width, curve };
  });
}

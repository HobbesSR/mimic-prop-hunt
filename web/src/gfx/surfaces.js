// Sample the mine's existing field in metres, at the same cell centres
// and with the same outside convention as Map::sd.
import { SIZE } from '../core.js';
import { lerp } from '../session.js';

export function wallDistance(sdf, x, z) {
  const { gx, gz, width, depth } = SIZE;
  const u = x * gx / width - 0.5, v = z * gz / depth - 0.5;
  if (u < 0 || v < 0 || u >= gx - 1 || v >= gz - 1) return -1;
  const col = Math.floor(u), row = Math.floor(v);
  const i = row * gx + col;
  const a = lerp(sdf[i], sdf[i + 1], u - col);
  const b = lerp(sdf[i + gx], sdf[i + gx + 1], u - col);
  return lerp(a, b, v - row);
}

// A sight ray can skim within a centimetre of a wall. Give the lens
// enough room for its near plane and the fixtures bolted to the rock.
export function cameraRoom(sdf, x, z, dx, dz, distance) {
  let travel = 0;
  while (travel < distance) {
    const radius = Math.min(0.28, 0.04 + 0.45 * travel);
    const gap = wallDistance(sdf, x + dx * travel, z + dz * travel) - radius;
    if (gap <= 0.01) break;
    travel += Math.max(0.025, gap * 0.66);
  }
  return Math.min(travel, distance);
}

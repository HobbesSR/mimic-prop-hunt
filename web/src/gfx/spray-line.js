// The last length of the spray line, from the riser in the Shaft to the crew's tank, and the sign over the tank.
import { STATION } from '../core.js';
import { culprit } from '../card.js';
import { paint } from '../glyphs.js';

export const SPRAY = '#7dffb0', STOPPED = '#ff5a3c';
const BACK = '#07130d';

/** Along the wall that the riser and the tank share. `pipe(from, to)` puts one length in the mine. */
export function plumb(stations, pipe) {
  const tank = stations.find((s) => s.what === STATION.resupply), riser = stations.find((s) => s.what === STATION.valve && !s.sector);
  if (!tank || !riser || Math.abs(riser.x - tank.x) > 0.3) return;
  const away = Math.sign(tank.z - riser.z), x = riser.x - 0.07, to = tank.z - away * 0.5, high = 2.72;
  pipe([x, high, riser.z], [x, high, to]);
  pipe([x, high + 0.075, to], [x, 2.36, to]);
}

/** What is in the tank, and if no more is coming, the thing that stops it and where it is. */
export function tankSign({ c, g, texture }, stock, stop) {
  const w = c.width, h = c.height, font = (px) => { g.font = `bold ${px}px "Bahnschrift", "DIN Alternate", "Arial Narrow", sans-serif`; };
  g.fillStyle = BACK; g.fillRect(0, 0, w, h);
  g.textBaseline = 'middle'; g.textAlign = 'left';
  const size = stop ? 108 : 150, y = stop ? 10 : (h - size) / 2;
  font(stop ? 112 : 150);
  const wide = size + 26 + g.measureText(String(stock)).width, x = (w - wide) / 2;
  g.fillStyle = stock ? SPRAY : STOPPED;
  paint(g, 'spray', x, y, size, g.fillStyle, BACK);
  g.fillText(String(stock), x + size + 26, y + size / 2 + 6);
  if (stop) {
    const { icon, place } = culprit(stop);
    font(50);
    const text = place.toUpperCase(), all = 66 + 62 + g.measureText(text).width, from = (w - all) / 2;
    paint(g, 'broken', from, h - 68, 56, STOPPED, BACK);
    paint(g, icon, from + 64, h - 68, 56, '#f0dcc2', BACK);
    g.fillStyle = STOPPED; g.fillText(text, from + 134, h - 36);
  }
  texture.needsUpdate = true;
}

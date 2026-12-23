// Parts face -z and move about the asset origins in the suit fitting.
import { model, SUITS } from './models.js';

const suits = new WeakMap();

function dyed(name, [r, g, b]) {
  const original = model(name);
  const { cloth } = original.userData;
  if (!cloth.length) return original;
  const part = original.clone();
  const { color } = part.attributes;
  for (const { start, length, shade } of cloth) {
    for (let i = start; i < start + length; i++) color.setXYZ(i, r * shade, g * shade, b * shade);
  }
  return part;
}

export function minerParts(suit) {
  const { color } = SUITS[suit];
  if (!suits.has(color)) {
    suits.set(color, {
      torso: dyed('torso', color), head: dyed('head', color),
      upperArm: dyed('upperArm', color), forearm: dyed('forearm', color),
      thigh: dyed('thigh', color), shin: dyed('shin', color), boot: dyed('boot', color),
      core: model('core'), sprayer: model('sprayer'), pick: model('pick'), scanner: model('scanner'),
    });
  }
  return suits.get(color);
}

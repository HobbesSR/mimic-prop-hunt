// Sign paint, in display sRGB. CSS, the printed plates in the mine and
// the map use these same inks. Region bands have their own key in regions.js.
export const INK = {
  enamel: '#10191c', bone: '#e9dfc7', dust: '#a49c8a', amber: '#ffae3d', bruise: '#b78cff',
  cell: '#6cc4ff', mist: '#7dffb0', raw: '#ff5a3c', warning: '#ff9876',
  lift: '#ffc05a', lamp: '#ffd27d', unlit: '#77736a',
  wrench: '#ff9966', harness: '#74f7cf', drill: '#ffd563', crimper: '#f2e3b3',
};

export const SIGN_INK = {
  miner: INK.amber, mimic: INK.bruise, sonar: INK.bruise, spore: INK.bruise,
  seam: INK.amber, heap: INK.amber, cart: INK.amber, lift: INK.lift, call: INK.lift,
  cell: INK.cell, lamp: INK.lamp, headlamp: INK.lamp, power: INK.lamp, flare: INK.lamp,
  scan: INK.mist, servo: INK.mist, spray: INK.mist, valve: INK.mist, leak: INK.mist, pump: INK.mist,
  wrench: INK.wrench, harness: INK.harness, drill: INK.drill, crimper: INK.crimper,
  collar: INK.lift, kit: INK.crimper, kitBench: INK.crimper, bench: INK.harness, broken: INK.raw,
  clear: INK.mist, target: INK.mist, pinned: INK.raw, shade: INK.bruise, fuel: INK.amber,
  press: INK.amber, still: INK.mist, maker: INK.crimper, battery: INK.lamp,
};

export function applyPalette() {
  const style = document.documentElement.style;
  for (const [name, value] of Object.entries(INK)) style.setProperty('--' + name, value);
}

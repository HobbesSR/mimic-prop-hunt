// How a miner moves, as lines to read: node tools/motion.mjs [--out=-suffix] [--strides=3] [move ...]
// Draws the path of every joint from the side, the front and above, the turn of each part of the
// spine and the arms, and where the weight of the body and its pack falls. No build needed.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { Euler, Quaternion, Vector3 } from 'three';
import './load-models.mjs';
import { KIT, TOOL } from '../web/src/core.js';
import { MinerBody } from '../web/src/gfx/creatures.js';

const MOVES = {
  rest: {}, stroll: { ahead: 1.3 }, creep: { ahead: 1.55, crouch: true },
  walk: { ahead: 3.1 }, run: { ahead: 4.75 }, strafe: { right: 3.1 }, back: { ahead: -3.1 },
  spray: { ahead: 3.1, tool: TOOL.spray }, pack: { kit: KIT.drill }, cell: { core: true }, carry: { ahead: 2.2, core: true },
};
const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string', default: '' }, strides: { type: 'string', default: '3' } } });
const names = positionals.length ? positionals : ['walk', 'run', 'rest'];
const count = Number(values.strides);
if (!Number.isInteger(count) || count < 1) throw Error('Give --strides a positive whole number.');
for (const name of names) if (!Object.hasOwn(MOVES, name)) throw Error(`Choose from ${Object.keys(MOVES).join(', ')}`);
const DT = 1 / 60, folder = fileURLToPath(new URL('../.shots/', import.meta.url));
mkdirSync(folder, { recursive: true });

/** Kilograms, and where each part's weight sits in its own frame. The suit shares its wearer's weight; the pack does not. */
const MASS = [
  [(b) => b.pelvis, 15, [0, 0, 0]], [(b) => b.torso, 34, [0, 0.33, -0.01]], [(b) => b.head, 9, [0, 0.17, -0.02]],
  [(b) => b.torso, 22, [0, 0.29, 0.21]],
  ...[0, 1].flatMap((i) => [
    [(b) => b.arms[i].upper, 3.2, [0, -0.13, 0]], [(b) => b.arms[i].lower, 2.6, [0, -0.15, 0]],
    [(b) => b.legs[i].thigh, 9.5, [0, -0.17, 0]], [(b) => b.legs[i].shin, 4.6, [0, -0.17, 0]], [(b) => b.legs[i].boot, 2.4, [0, -0.07, -0.04]],
  ]),
];
const JOINTS = {
  head: [(b) => b.head, [0, 0.2, 0]], neck: [(b) => b.head, [0, 0, 0]], ribs: [(b) => b.torso, [0, 0.33, 0]], belly: [(b) => b.torso, [0, 0.16, 0]], hips: [(b) => b.pelvis, [0, 0, 0]],
  ...Object.fromEntries([0, 1].flatMap((i) => [
    [`shoulder${i}`, [(b) => b.arms[i].upper, [0, 0, 0]]], [`elbow${i}`, [(b) => b.arms[i].lower, [0, 0, 0]]],
    [`wrist${i}`, [(b) => b.arms[i].hand, [0, 0, 0]]], [`knuckle${i}`, [(b) => b.arms[i].hand, [0, 0.12, 0]]],
    [`thigh${i}`, [(b) => b.legs[i].thigh, [0, 0, 0]]], [`knee${i}`, [(b) => b.legs[i].shin, [0, 0, 0]]], [`ankle${i}`, [(b) => b.legs[i].boot, [0, 0, 0]]],
  ])),
};

function record({ ahead = 0, right = 0, crouch = false, core = false, kit = KIT.none, tool = TOOL.hands }) {
  const body = new MinerBody(1), frames = [], q = new Quaternion(), e = new Euler(), p = new Vector3();
  const mass = [...MASS];
  if (kit) mass.push([(b) => b.stowed, 4, [0, 0, 0]]);
  if (core) mass.push([(b) => b.core, 15, [0, 0.2, 0]]);
  const total = mass.reduce((sum, [, kg]) => sum + kg, 0), marks = [];
  const pose = { slot: 1, name: 1, alive: true, vx: right, vz: -ahead, pitch: 0, yaw: 0, held: 0, job: 0, jobT: 0,
    tool, kit, cells: +core, crouch, sprint: ahead > 4 };
  for (let i = 0; i < 700; i++) {
    const t = i * DT;
    body.update(DT, t, { ...pose, x: right * t, z: -ahead * t }, {});
    body.root.updateWorldMatrix(true, true);
    const here = (part, at) => p.set(...at).applyMatrix4(part.matrixWorld).sub(body.root.position).toArray();
    const angles = (part) => { e.setFromQuaternion(part.getWorldQuaternion(q), 'YXZ'); return [e.x, e.y, e.z].map((a) => a * 180 / Math.PI); };
    const f = { t, down: body.steps.feet.map((foot) => foot.progress === 1), at: {}, turn: {} };
    for (const [name, [part, at]] of Object.entries(JOINTS)) f.at[name] = here(part(body), at);
    for (const [name, part] of [['pelvis', body.pelvis], ['ribs', body.torso], ['head', body.head]]) f.turn[name] = angles(part);
    for (const [k, arm] of body.arms.entries()) {
      f.turn[`elbow${k}`] = [2 * Math.acos(Math.min(1, Math.abs(arm.lower.quaternion.w))) * 180 / Math.PI];
      f.turn[`wrist${k}`] = [2 * Math.acos(Math.min(1, Math.abs(q.copy(arm.rest).invert().multiply(arm.hand.quaternion).w))) * 180 / Math.PI];
    }
    f.weight = [0, 0, 0];
    for (const [part, kg, at] of mass) here(part(body), at).forEach((x, k) => { f.weight[k] += x * kg / total; });
    if (body.steps.landed && body.steps.last === 1) marks.push(i);
    frames.push(f);
  }
  body.dispose();
  if (!ahead && !right) return { frames: frames.slice(-240) };
  const end = marks.at(-1), start = marks.at(-1 - count);
  if (start === undefined) throw Error(`Only recorded ${marks.length - 1} full strides at this speed.`);
  return { frames: frames.slice(start, end), stride: (end - start) / count };
}

const mean = (list) => list.reduce((p, q) => p + q, 0) / list.length;
const spread = (list) => Math.max(...list) - Math.min(...list);
/** How far `b` runs behind `a` in a stride, in degrees. */
function lag(a, b, stride) {
  if (!stride) return 'n/a';
  const wave = (x) => {
    let s = 0, c = 0;
    const m = mean(x);
    x.forEach((v, i) => {
      const phase = 2 * Math.PI * i / stride;
      s += (v - m) * Math.sin(phase);
      c += (v - m) * Math.cos(phase);
    });
    return Math.atan2(s, c);
  };
  const angle = (wave(b) - wave(a)) * 180 / Math.PI;
  return `${Math.round((angle + 540) % 360 - 180)}° of the stride`;
}
function facts({ frames, stride }) {
  const path = (name, k) => frames.map((f) => f.at[name][k]), turn = (name, k = 0) => frames.map((f) => f.turn[name][k]);
  const out = {}, one = frames.slice(0, Math.round(stride ?? frames.length));
  const cm = (name) => [2, 0, 1].map((k) => (100 * spread(path(name, k))).toFixed(0)).join(' × ');
  // Signed area cancels any part of the path retraced on the way back.
  let area = 0;
  one.forEach((f, i) => {
    const a = f.at.knuckle1, b = one[(i + 1) % one.length].at.knuckle1;
    area += (a[0] * b[2] - b[0] * a[2]) / 2;
  });
  out['right hand, cm fore-aft × across × up'] = cm('knuckle1');
  out['hand path encloses from above, cm²'] = Math.abs(area * 1e4).toFixed(0);
  out['elbow range, wrist range'] = `${spread(turn('elbow1')).toFixed(0)}°, ${spread(turn('wrist1')).toFixed(0)}°`;
  out['yaw range pelvis, ribs, head'] = ['pelvis', 'ribs', 'head'].map((n) => `${spread(turn(n, 1)).toFixed(0)}°`).join(', ');
  out['tilt range pelvis, ribs, head'] = ['pelvis', 'ribs', 'head'].map((n) => `${spread(turn(n, 2)).toFixed(0)}°`).join(', ');
  out['nod range pelvis, ribs, head'] = ['pelvis', 'ribs', 'head'].map((n) => `${spread(turn(n, 0)).toFixed(1)}°`).join(', ');
  out['right glove behind the left ankle, fore-aft'] = lag(path('ankle0', 2), path('knuckle1', 2), stride);
  out['ribs behind the opposite of the hips'] = lag(turn('pelvis', 1).map(x => -x), turn('ribs', 1), stride);
  for (const joint of ['ribs', 'belly']) {
    const distances = frames.map(({ at }) => {
      const [hip, point, neck] = [at.hips, at[joint], at.neck].map(p => new Vector3(...p));
      return neck.sub(hip).normalize().cross(point.sub(hip)).length();
    });
    out[`${joint} off the line from hips to neck, mm`] = (1000 * Math.max(...distances)).toFixed(0);
  }
  out['ribs pitch, mean'] = `${mean(turn('ribs')).toFixed(1)}°`;
  // A boot reaches 19 cm ahead of the ankle and 10 behind. Ignore flight.
  const off = frames.filter(f => f.down.some(Boolean)).map(f => {
    const feet = [0, 1].filter(i => f.down[i]);
    return mean(feet.map(i => f.at[`ankle${i}`][2])) - f.weight[2];
  });
  out['weight ahead of the standing ankles, cm: mean, range'] = `${(100 * mean(off)).toFixed(1)}, ${(100 * Math.min(...off)).toFixed(0)} to ${(100 * Math.max(...off)).toFixed(0)}`;
  return out;
}

const HUE = { head: '#444', ribs: '#0a7d5a', hips: '#b3541e', shoulder: '#7b61c9', elbow: '#2f7fd1', knuckle: '#d1345b', knee: '#c59a12', ankle: '#666' };
const LIMBS = [['head', 'neck'], ['neck', 'ribs'], ['ribs', 'belly'], ['belly', 'hips'], ['shoulder0', 'neck'], ['neck', 'shoulder1'], ['thigh0', 'hips'], ['hips', 'thigh1'],
  ...[0, 1].flatMap((i) => [[`shoulder${i}`, `elbow${i}`], [`elbow${i}`, `wrist${i}`], [`wrist${i}`, `knuckle${i}`], [`thigh${i}`, `knee${i}`], [`knee${i}`, `ankle${i}`]])];
function views({ frames, stride }) {
  const one = frames.slice(0, Math.round(stride ?? frames.length) + 1), S = 230;
  const see = { side: ([x, y, z]) => [-z, -y], front: ([x, y]) => [-x, -y], above: ([x, y, z]) => [x, z - 1] };
  return Object.entries(see).map(([name, to], n) => {
    const at = (p) => { const [a, b] = to(p); return `${(190 + 380 * n + a * S).toFixed(1)},${(470 + b * S).toFixed(1)}`; };
    let svg = `<text x="${20 + 380 * n}" y="24">${name}</text>`;
    for (let i = 0; i < one.length; i += Math.max(1, Math.round(one.length / 8))) for (const [a, b] of LIMBS) {
      if (name === 'above' && /knee|ankle|thigh/.test(a + b)) continue;
      svg += `<polyline points="${at(one[i].at[a])} ${at(one[i].at[b])}" stroke="#000" stroke-opacity="${0.1 + 0.05 * (/1$/.test(a + b) ? 2 : 0)}" stroke-width="3"/>`;
    }
    for (const [joint, hue] of Object.entries(HUE)) for (const side of joint in JOINTS ? [''] : [0, 1]) {
      if (name === 'above' && /knee|ankle/.test(joint)) continue;
      svg += `<polyline fill="none" stroke="${hue}" stroke-width="2.5" points="${one.map((f) => at(f.at[joint + side])).join(' ')}"/>`;
    }
    if (name === 'side') svg += `<polyline fill="none" stroke="red" stroke-width="4" points="${one.map((f) => at(f.weight)).join(' ')}"/>`;
    return svg;
  }).join('');
}
function curves({ frames }) {
  const rows = [['yaw', 1, 15], ['tilt', 2, 10], ['nod', 0, 20]].map(([name, k, scale]) => [name, scale, ['pelvis', 'ribs', 'head'].map((n) => [n, frames.map((f) => f.turn[n][k])])]);
  rows.push(['arm joints', 110, ['elbow1', 'wrist1'].map((n) => [n, frames.map((f) => f.turn[n][0])])]);
  const hue = { pelvis: '#b3541e', ribs: '#0a7d5a', head: '#444', elbow1: '#2f7fd1', wrist1: '#d1345b' };
  return rows.map(([name, minimum, lines], r) => {
    const peak = Math.max(...lines.flatMap(([, series]) => series.map(Math.abs)));
    const scale = Math.max(minimum, 5 * Math.ceil(peak / 5));
    const y = 86 + r * 125, joints = r === 3, mid = joints ? y + 45 : y;
    const label = `${name}, ${joints ? '0–' : '±'}${scale}°`;
    const axis = `<text x="1160" y="${y - 53}">${label}</text><line x1="1160" x2="1660" y1="${mid}" y2="${mid}" stroke="#ccc"/>`;
    return axis + lines.map(([n, series], i) => {
      const points = series.map((a, j) => {
        const x = 1160 + 500 * j / (series.length - 1);
        return `${x.toFixed(1)},${(mid - (joints ? 90 : 45) * a / scale).toFixed(1)}`;
      });
      return `<text x="${1310 + i * 70}" y="${y - 53}" fill="${hue[n]}">${n}</text><polyline fill="none" stroke="${hue[n]}" stroke-width="2" points="${points.join(' ')}"/>`;
    }).join('');
  }).join('');
}

const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1700, height: 540 } });
  for (const name of names) {
    const moves = record(MOVES[name]);
    console.log(`\n${name}`);
    for (const [k, v] of Object.entries(facts(moves))) console.log(`  ${k.padEnd(56)} ${v}`);
    await page.setContent(`<body style="margin:0;background:#fff"><svg width="1700" height="540" font-family="sans-serif" font-size="14">${views(moves)}${curves(moves)}</svg>`);
    await page.screenshot({ path: `${folder}motion-${name}${values.out}.png` });
  }
} finally { await browser.close(); }

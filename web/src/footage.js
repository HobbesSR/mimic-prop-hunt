// Reconstruct a finished local match from its seed and any solo controls.
// Only keep the few seconds around the chosen decisions in memory.
import { TICK, decode, eventSequence, readReport, snapshotTime } from './core.js';
import { clamp, poses } from './session.js';
import { castNames } from './cast.js';
import { highlights } from './stories.js';

const limit = 72000;
const step = Math.fround(TICK);
const mismatch = 'This shift played out differently. Its original map is still available.';

export async function finishBots(game, progress) {
  for (let tick = 0; tick < limit; tick += 60) {
    for (let n = 0; n < 60; n++) game.step();
    const data = game.report();
    if (data) return data;
    if (progress && tick % 300 === 0) await progress(tick * TICK);
  }
  return null;
}

/** Cut a match using the same editor and rider selection on the shelf
 * and at the end of a solo game. Preserve the exact last view for the seats. */
export async function cutFilm(core, { game, inputLog }, original, progress) {
  const report = original?.data ?? await finishBots(game, progress);
  if (!report) throw new Error('The shift ran too long to show.');
  const finalFrame = game.snapshot(0);
  const last = decode(finalFrame);
  const cuts = original?.cuts ?? highlights(readReport(report), castNames(last.actors));
  if (!cuts.length) throw new Error('No encounters to show in this shift.');
  const rider = last.actors.find(a => !a.mimic && a.escaped) ?? last.actors.find(a => !a.mimic && a.alive);
  const takes = await recordCuts(core, { ...game, inputLog, rider: rider?.slot }, report, cuts,
    progress && (t => progress(t, t / last.time)));
  return { report, finalFrame, takes };
}

/** The second pass must reproduce the chronicle, including the moments
 * outside the edit. A possession occurs between inputs, even on a long frame. */
export async function recordCuts(core, setup, report, cuts, progress) {
  const { seed, miners, mimics, awake, descent, inputLog, rider } = setup;
  const { time: end } = readReport(report);
  const game = core.recordedGame(seed, miners, mimics, awake);
  try {
    const takes = cuts.map(cut => {
      // Miner slots come first. Only encounters with a known hunter get a
      // second camera. Use an actual rider for the departure when possible.
      const slot = cut.cast.find(id => id < miners) ?? rider ?? 0;
      const other = cut.cast.find(id => id >= miners);
      const hunter = other === undefined ? null : { slot: other, frames: [] };
      return { cut, slot, frames: [], hunter };
    });
    let slot = inputLog ? game.join(inputLog.team === 'mimic' ? 1 : 0) : 0;
    if (descent) game.descend(descent);
    // A solo miner takes the controls on landing. The edit still runs from the top of the shaft.
    const start = inputLog?.team === 'miner' && descent ? descent : 0;
    let index = 0, time = 0, seen = 0, possession = 0;
    const ticks = inputLog ? start + inputLog.inputs.length : limit;
    for (let tick = 0; tick < ticks; tick++) {
      if (inputLog && tick >= start) {
        const command = tick - start;
        while (inputLog.possessions[possession]?.tick === command) {
          const change = inputLog.possessions[possession++];
          slot = game.possess(slot, change.hive);
          if (slot !== change.slot) throw new Error(mismatch);
        }
        game.input(slot, inputLog.inputs[command]);
      }
      game.step();
      // The core accumulates single-precision time once per tick.
      time = Math.fround(time + step);
      const take = takes[index];
      if (take && time >= take.cut.from && (tick % 2 === 0 || time >= take.cut.to)) {
        const flat = game.snapshot(take.slot, seen);
        // Both snapshots use the same tick and event cursor. Each seat still
        // gets its own sights, sounds and private controls from the core.
        if (take.hunter) take.hunter.frames.push(game.snapshot(take.hunter.slot, seen));
        seen = eventSequence(flat);
        take.frames.push(flat);
        if (time >= take.cut.to) index++;
      }
      if (time >= end) break;
      if (progress && tick % 300 === 0) await progress(time);
    }
    const copy = game.report();
    if (takes.some(take => !take.frames.length) || copy?.length !== report.length || !copy.every((n, i) => n === report[i])) {
      throw new Error(mismatch);
    }
    return takes;
  } finally {
    game.free();
  }
}

// Set a tripod beside the action. Test the wall clearance on both sides of
// the miner so the camera stays in the same room through the whole shot.
export function tripod(game, { cut, frames }) {
  const centre = decode(frames.find(frame => snapshotTime(frame) >= cut.time) ?? frames.at(-1));
  const miner = centre.actors.find(a => a.slot === centre.slot);
  const angle = cut.type === 'ending' ? 0 : (cut.yaw ?? miner.yaw) + 1.2;
  // The call announcement comes from the lift, a few metres behind the operator.
  const { x, z } = cut.type === 'call' ? miner : cut;
  let best, score = -Infinity;
  for (const turn of [0, -2.4, 0.65, -3.05, -0.55, -1.85, 1.25, -3.65, -1.2]) {
    const yaw = angle + turn, dx = Math.sin(yaw) * 4, dz = Math.cos(yaw) * 4;
    const range = game.reach(x, z, x + dx, z + dz);
    const distance = Math.max(0.2, range - 0.08);
    const cx = x + dx * distance, cz = z + dz * distance;
    const clear = !cut.cast.includes(miner.slot) || game.reach(miner.x, miner.z, cx, cz) > 0.95;
    const value = distance + (clear ? 0.45 : 0);
    if (value <= score) continue;
    score = value;
    best = { x: cx, y: 2.15, z: cz, yaw, pitch: -Math.atan2(1.15, 4 * distance), fov: 65, lamp: true,
      exposure: 1.85, haze: 0.68 };
  }
  return best;
}

// The longest sonar return fades in under two seconds. Use only this
// hunter’s own samples. The first frame can contain events from before
// the cut, when the event cursor still belonged to the previous shot.
function recentSounds(frames, cursor, time) {
  let first = cursor;
  while (first > 1 && time - snapshotTime(frames[first - 1]) < 2) first--;
  const history = [];
  for (let i = Math.max(1, first); i <= cursor; i++) {
    if (eventSequence(frames[i]) === eventSequence(frames[i - 1])) continue;
    const snap = decode(frames[i]);
    for (const event of snap.events) history.push({ event, age: time - snap.time });
  }
  return history;
}

/** Decode just the frames on either side of the playhead, emitting sounds
 * once on forward play and resetting the renderer on any cut or scrub. */
export function picture(take, time, previous, wide) {
  const { frames } = take;
  let cursor = previous?.cursor ?? 0;
  while (cursor + 1 < frames.length && snapshotTime(frames[cursor + 1]) <= time) cursor++;
  const before = previous?.cursor === cursor ? previous.before : decode(frames[cursor]);
  const next = previous?.cursor === cursor ? previous.next : cursor + 1 < frames.length ? decode(frames[cursor + 1]) : before;
  const mix = clamp((time - before.time) / (next.time - before.time || 1), 0, 1);
  // Interpolate towards the current sample so flags, disguises and grip
  // changes land with their events and never a frame early.
  const actors = poses(next, before, 1 - mix);
  const events = [];
  if (previous) {
    for (let n = previous.cursor + 1; n <= cursor; n++) {
      events.push(...(n === cursor ? before : decode(frames[n])).events);
    }
  }
  const me = actors.get(before.slot);
  const look = wide ? { free: take.camera } : { yaw: me.yaw, pitch: me.pitch };
  const view = { actors, snap: before, events, harm: null, lead: 0 };
  let history = null;
  if (!previous) history = me.mimic && !wide ? recentSounds(frames, cursor, time) : [];
  return { time, view, look, cursor, before, next, history };
}

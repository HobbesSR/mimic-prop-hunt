// What the player reads: needs, prompts, warnings, the scanner's trace and the map.
import { DISGUISED, FOCUS, GRIP, JOB, KINDS, LIFT, LIFT_STATE, LOOT, SIZE, STATION } from './core.js';
import { HIVE, SUITS } from './gfx/models.js';
import { SECTORS, SECTOR_PAINT } from './gfx/renderer.js';

const $ = (s) => document.querySelector(s);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const time = (t) => `${Math.floor(Math.ceil(t) / 60)}:${String(Math.ceil(t) % 60).padStart(2, '0')}`;

export class Hud {
  constructor() {
    this.root = $('#hud');
    this.text = new Map();
    this.marks = [];
    this.mapOn = false;
    this.trace = { t: 9, result: null };
  }
  /** Set text only when it changes, so sixty frames a second cost nothing. */
  #say(sel, value, html = false) {
    if (this.text.get(sel) === value) return;
    this.text.set(sel, value);
    $(sel)[html ? 'innerHTML' : 'textContent'] = value;
  }
  #class(sel, name, on) { $(sel).classList.toggle(name, !!on); }
  start(scenery, names = {}) {
    this.scenery = scenery;
    this.names = names;
    this.mapArt = null;
    this.trace = { t: 9, result: null };
    $('#feed').replaceChildren();
    this.root.hidden = false;
  }
  stop() { this.root.hidden = true; }
  name(a) { return a ? this.names[a.slot] ?? (a.mimic ? HIVE[a.name % HIVE.length] : SUITS[a.name % SUITS.length].name) : 'Someone'; }
  feed(message, tone = '') {
    const li = document.createElement('li');
    li.textContent = message;
    li.className = tone;
    li.addEventListener('animationend', () => li.remove());
    const list = $('#feed');
    list.append(li);
    while (list.children.length > 6) list.firstChild.remove();
  }

  react(e, view) {
    const { snap, actors } = view, self = snap.slot, hive = actors.get(self)?.mimic;
    const who = this.name(actors.get(e.a)), you = e.a === self;
    switch (e.what) {
      case 'coreTaken': this.feed(you ? 'You have a power core' : hive ? `${who} is carrying a core` : `${who} found a power core`, 'cell'); break;
      case 'coreFed': this.feed(['The lift took a core', 'The manifold took a core. More time on the clock', '', 'A sector is relit'][e.b], 'cell'); break;
      case 'oreBanked': this.feed(`${you ? 'You' : who} banked ${e.b} richium`); break;
      case 'loot': this.feed(['Nothing in here', 'A power core', 'Repellent, 2 sprays', 'A fuel cell', 'A flare'][e.a], e.a ? 'good' : ''); break;
      case 'grapple': if (!you) this.feed(hive ? `${this.name(actors.get(e.b % 100))} has ${who}` : `${who} is caught. Spray it off them`, hive ? 'good' : 'bad'); break;
      case 'eaten': this.feed(`${you ? 'You were' : `${who} was`} eaten`, hive ? 'good' : 'bad'); break;
      case 'freed': if (e.a !== e.b) this.feed(`${e.b === self ? 'You' : this.name(actors.get(e.b))} freed ${you ? 'you' : who}`, hive ? 'bad' : 'good'); break;
      case 'scanMimic': if (!you) this.feed(hive ? (e.b === self ? 'A scan found you' : 'A scan found one of us') : `${who} scanned a mimic`, 'bad'); else this.trace = { t: 0, result: 'mimic' }; break;
      case 'scanClear': this.trace = { t: 0, result: 'clear', shiver: e.b === 1 }; break;
      case 'scanStart': if (you) this.trace = { t: 0, result: null }; break;
      case 'blackout': this.feed(`${SECTORS[e.a]} has lost its lights`, hive ? 'good' : 'bad'); break;
      case 'sabotage': this.feed(`${SECTORS[e.a]}: power cut`, hive ? 'good' : 'bad'); break;
      case 'relight': this.feed(`${SECTORS[e.a]} is lit again`, hive ? 'bad' : 'good'); break;
      case 'act': this.feed(e.a === 1 ? 'The grid is failing' : 'The grid is almost gone', hive ? 'good' : 'bad'); break;
      case 'liftCalled': this.feed('The lift is coming', hive ? 'bad' : 'good'); break;
      case 'liftHere': this.feed('The lift is here', hive ? 'bad' : 'good'); break;
      case 'rally': if (!hive && !you) this.feed(`${who} is calling you over`); break;
      case 'burned': if (you || (hive && e.b === 0)) this.feed('Too bright to hold a shape here', 'bad'); break;
      case 'bluffed': this.feed('They believed it', 'good'); break;
      case 'hatched': this.feed('Another one hatches'); break;
      case 'resupplied': if (you) this.feed('Fuel and repellent full', 'good'); break;
    }
  }

  /** One line on what to do next, and one on why. */
  #task(s, me) {
    if (me.mimic) {
      if (s.me.grip !== GRIP.open || s.me.scanned) return ['', ''];
      if (s.lift !== LIFT_STATE.waiting) return ['The lift is coming. Don’t let them board', 'They have to stand close to the shaft and wait.'];
      if (s.me.set >= 1) return ['Wait for footsteps', 'Let a hand reach in, or grab whoever comes close.'];
      if (s.me.repelled > 0) return ['Get away', 'You can’t grab anyone until the repellent wears off.'];
      return s.me.blend < 0.4 ? ['Find somewhere you belong', 'Copy a prop, then stand beside others like it.'] : ['Set here, or stalk someone busy', s.me.bright ? 'It’s too bright here to hold a shape.' : 'Miners stand still while they mine and search.'];
    }
    const m = s.me;
    if (m.held) return ['', ''];
    if (s.lift === LIFT_STATE.open) return ['Get in the lift', 'It leaves with whoever is aboard.'];
    if (s.lift === LIFT_STATE.called) return ['Hold out by the shaft', 'Every mimic in the mine heard that.'];
    if (m.core) return s.cores < s.coresNeeded ? ['Take the core to the lift', s.spare ? 'Or spend it: the manifold buys time, a node relights its sector.' : 'You can’t spray with your hands full. Spraying drops it.'] : ['The lift is powered. Spend this core', 'The manifold buys time. A node relights its sector.'];
    if (s.canCall) return ['Call the lift', 'Use the console by the shaft.'];
    if (m.ore >= 4) return ['Take the richium to the lift', 'You’re carrying all you can.'];
    if (m.charges === 0) return ['You’re out of repellent', 'Refill at the locker in the shaft.'];
    if (m.fuel < 12) return ['You’re out of fuel', 'You can’t run. Refill at the locker in the shaft.'];
    if (s.cores < s.coresNeeded) return ['Find power cores', 'Look in closed crates, lockers, toolboxes, carts and desks. Some glow in cradles.'];
    return ['Mine richium', m.ore ? 'Bank it at the lift console.' : 'Gold veins in the rock, mostly in Excavation.'];
  }

  #prompt(s, me) {
    const m = s.me;
    if (me.mimic) {
      if (m.grip === GRIP.digest) return ['', 'Digesting', m.gripT];
      if (m.grip !== GRIP.open) return null;
      if (m.job === JOB.morph) return ['', 'Changing', m.jobT];
      if (m.job === JOB.sabotage) return ['E', 'Cutting the power', m.jobT];
      if (m.prey >= 0 && m.cooldown <= 0 && m.repelled <= 0 && m.grip === GRIP.open) return ['Left mouse', 'Grab', 0];
      if (m.set > 0) return null;
      if (m.focus === FOCUS.prop) { const p = this.scenery.props[m.focusId]; return p.kind === me.kind && p.tint === me.tint ? null : ['E', `Copy the ${KINDS[p.kind].name}`, 0]; }
      if (m.focus === FOCUS.station) return ['E', 'Hold to cut the power', 0];
      return null;
    }
    const busy = { [JOB.search]: 'Searching', [JOB.mine]: 'Mining', [JOB.resupply]: 'Refilling', [JOB.feed]: 'Loading the core', [JOB.deposit]: 'Banking', [JOB.callLift]: 'Calling the lift' }[m.job];
    if (busy) return ['E', busy, m.jobT];
    if (m.focus === FOCUS.core) return m.core ? null : ['E', 'Pick up the core', 0];
    if (m.focus === FOCUS.prop) {
      const p = m.focusId >= DISGUISED ? s.disguised.find((d) => d.handle === m.focusId) : this.scenery.props[m.focusId];
      if (!p) return null;
      if (m.offer) return ['E', p.kind === 11 ? 'Take the core' : `Search the ${KINDS[p.kind].name}`, 0];
      const used = m.focusId >= DISGUISED ? p.used : s.used[m.focusId];
      return used && KINDS[p.kind].opens ? ['', 'Already empty', 0] : null;
    }
    if (m.focus === FOCUS.vein) return m.offer ? ['E', 'Hold to mine', 0] : ['', m.core ? 'Your hands are full' : 'You can’t carry more', 0];
    if (m.focus === FOCUS.station) {
      const st = this.scenery.stations[m.focusId];
      if (m.offer) return ['E', { [JOB.feed]: ['Load the core into the lift', 'Feed the core to the manifold', '', `Relight ${SECTORS[st.sector]}`][st.what], [JOB.deposit]: `Bank ${m.ore} richium`, [JOB.callLift]: 'Hold to call the lift', [JOB.resupply]: 'Hold to refill fuel and repellent' }[m.offer], 0];
      if (st.what === STATION.lift) return ['', s.lift === LIFT_STATE.waiting ? `Needs ${Math.max(0, s.coresNeeded - s.cores)} more cores, ${Math.max(0, s.quota - s.ore)} more richium` : 'On its way', 0];
      if (st.what === STATION.resupply) return ['', 'You’re fully stocked', 0];
      return ['', m.core && !s.spare ? 'The lift needs this core' : st.what === STATION.manifold ? 'Takes a core. Buys time' : 'Takes a core. Relights this sector', 0];
    }
    return null;
  }

  update(dt, view, renderer) {
    const { snap: s, actors } = view, me = actors.get(s.slot);
    if (!me) return;
    for (const e of view.events) this.react(e, view);
    const m = s.me, alive = me.alive && !me.escaped;
    this.root.className = me.mimic ? 'mimic' : 'miner';

    this.#say('#clock', s.lift === LIFT_STATE.called ? `Lift in ${Math.ceil(s.liftT)}` : s.lift === LIFT_STATE.open ? `Leaving in ${Math.ceil(s.liftT)}` : time(s.clock));
    this.#class('#clock', 'late', s.lift === LIFT_STATE.waiting ? s.clock < 60 : s.lift === LIFT_STATE.open);
    const pips = (n, of) => `<span class="pips">${Array.from({ length: of }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;
    this.#say('#cores', `Cores ${pips(s.cores, s.coresNeeded)}`, true);
    this.#say('#ore', `Richium ${s.ore} of ${s.quota}`);
    const [main, note] = alive ? this.#task(s, me) : ['', ''];
    this.#say('#task-main', main);
    this.#say('#task-note', note);

    const p = alive && !m.held ? this.#prompt(s, me) : null;
    this.#class('#prompt', 'on', p);
    if (p) {
      $('#prompt kbd').hidden = !p[0];
      this.#say('#prompt kbd', p[0]);
      this.#say('#prompt span', p[1] ?? '');
      $('#prompt i').style.scale = `${p[2]} 1`;
    }
    $('#cross').hidden = !alive || (me.mimic && m.set > 0.5 && m.prey < 0);
    this.#class('#cross', 'hot', p?.[0] && !me.mimic);
    this.#class('#cross', 'prey', me.mimic && m.prey >= 0 && m.cooldown <= 0);

    if (me.mimic) {
      this.#say('#shape', cap(KINDS[me.kind].name) + (me.used ? ', opened' : ''));
      $('#blend').style.setProperty('--v', m.blend);
      $('#sonar').style.setProperty('--v', 1 - m.sonar);
      const left = Math.ceil(Math.max(m.repelled, m.cooldown));
      this.#say('#state', m.repelled > 0 ? `Burning. ${left}` : m.tag > 0 ? `They can see you for ${Math.ceil(m.tag)}` : m.set >= 1 ? 'Set. Space to get up' : m.seen ? 'Someone is watching you' : m.bright ? 'Too bright to set' : 'Unseen. Space to set');
      const hold = m.scanned && alive;
      this.#class('#breath', 'on', hold);
      if (hold) {
        const steady = Math.abs(m.needle) < 1;
        this.#class('#breath', 'steady', steady);
        this.#class('#breath kbd:first-child', 'press', m.needle >= 1);
        this.#class('#breath kbd:last-child', 'press', m.needle <= -1);
        this.#say('#breath strong', steady ? 'Let go' : m.needle > 0 ? 'Move left' : 'Move right');
        $('#breath i').style.left = `${(m.needle + 3) / 6 * 100}%`;
        $('#breath').style.setProperty('--remaining', 1 - m.scanT);
      }
    } else {
      $('#fuel').style.setProperty('--v', m.fuel / 100);
      this.#class('#fuel', 'low', m.fuel < 15);
      this.#say('#charges', pips(m.charges, Math.max(m.fullCharges, m.charges)), true);
      this.#say('#flares', String(m.flares));
      this.#say('#carry', m.core ? 'Carrying a power core' : m.ore ? `Carrying ${m.ore} richium` : '');
      this.#class('#breath', 'on', false);
    }
    this.#alarm(s, me, alive);
    this.#scanner(dt, s, me);
    this.#labels(s, me, actors, renderer);

    this.#class('#after', 'on', !me.alive && !me.mimic && s.outcome === 0);
    if (!me.alive) {
      const crew = [...actors.values()].some((a) => !a.mimic && a.alive && !a.human);
      this.#say('#after-note', 'You’re not finished yet.');
      this.#say('#after .keys', `${crew ? '<span><kbd>1</kbd> Wake up as another miner</span>' : ''}<span><kbd>2</kbd> Join the hive</span>`, true);
    }
    this.#class('#map', 'on', this.mapOn);
    if (this.mapOn) this.#map(s, me, actors);
  }

  #alarm(s, me, alive) {
    const m = s.me;
    let a = null;
    if (alive && m.held === 1) a = m.charges > 0 ? ['Spray it!', 'Left mouse, before it pulls you in', 1 - m.squeeze] : ['It has you', 'You’re out of repellent. Get clear', 1 - m.squeeze];
    if (alive && m.held === 2) a = ['Held fast', 'Someone has to spray it off you', 1 - m.squeeze];
    if (alive && m.grip === GRIP.snare) a = ['Pulling them in', '', m.gripT];
    if (alive && m.grip === GRIP.grapple) a = ['Eating', 'Their friends will be coming', m.gripT];
    this.#class('#alarm', 'on', a);
    if (!a) return;
    this.#say('#alarm-main', a[0]);
    this.#say('#alarm-note', a[1]);
    $('#alarm i').style.scale = `${a[2]} 1`;
  }

  #scanner(dt, s, me) {
    const t = this.trace, busy = s.me.job === JOB.scan;
    t.t += dt;
    const on = !me.mimic && me.alive && (busy || (t.result && t.t < 2.2));
    this.#class('#trace', 'on', on);
    if (!on) return;
    this.#class('#trace', 'found', !busy && t.result === 'mimic');
    this.#say('#trace p', busy ? 'Scanning' : t.result === 'mimic' ? 'Mimic' : 'Clear');
    const c = $('#trace canvas'), g = c.getContext('2d'), now = performance.now() / 1000;
    g.clearRect(0, 0, c.width, c.height);
    g.strokeStyle = !busy && t.result === 'mimic' ? '#ff5a3c' : '#7dffb0';
    g.lineWidth = 2;
    g.beginPath();
    for (let x = 0; x <= c.width; x += 2) {
      const u = x / c.width;
      let y = Math.sin(u * 40 + now * 9) * 1.5;
      if (busy) y += Math.sin(u * 90 + now * 31) * 9 * Math.random() * (u < s.me.jobT ? 1 : 0.15);
      else if (t.result === 'mimic') y += Math.sin(u * 25 - now * 14) * 22 * Math.exp(-Math.pow((u - 0.5) * 3, 2)) + (Math.random() - 0.5) * 9;
      // Something held its breath. The line is almost flat.
      else if (t.shiver) y += Math.sin(u * 60 + now * 6) * 5 * Math.exp(-Math.pow((u - 0.62) * 12, 2));
      g.lineTo(x, c.height / 2 + y);
    }
    g.stroke();
  }

  #labels(s, me, actors, renderer) {
    const want = [];
    const add = (x, y, z, text, kind = '') => { const p = renderer.project(x, y, z); if (p) want.push({ ...p, text, kind }); };
    const blind = me.mimic && s.me.set > 0.4;
    for (const a of actors.values()) {
      if (a.slot === s.slot || !a.alive || a.escaped) continue;
      const d = Math.round(Math.hypot(a.x - me.x, a.z - me.z));
      if (!me.mimic && !a.mimic) {
        if (a.held === 2) add(a.x, 1.7, a.z, `${this.name(a)}, ${d} m`, 'help');
        else if (d < 16 && renderer.game.reach(me.x, me.z, a.x, a.z) > 0.95) add(a.x, 2.05, a.z, this.name(a));
      } else if (me.mimic && a.mimic) add(a.x, 1.4, a.z, `${this.name(a)}, ${d} m`, 'kin');
      else if (me.mimic && !blind && d < 12 && renderer.game.reach(me.x, me.z, a.x, a.z) > 0.95) add(a.x, 2.05, a.z, this.name(a));
    }
    if (!me.mimic && me.alive) {
      const m = s.me, d = Math.round(Math.hypot(LIFT.x - me.x, LIFT.z - me.z));
      if ((m.core || m.ore >= 4 || s.canCall || s.lift !== LIFT_STATE.waiting || m.charges === 0 || m.fuel < 12) && d > 7) add(LIFT.x, 3, LIFT.z, `The shaft, ${d} m`, 'goal');
    }
    const box = $('#marks');
    while (this.marks.length < want.length) { const e = document.createElement('span'); box.append(e); this.marks.push(e); }
    this.marks.forEach((e, i) => {
      const w = want[i];
      e.hidden = !w;
      if (!w) return;
      e.style.left = `${w.x}px`; e.style.top = `${w.y}px`;
      if (e.textContent !== w.text) e.textContent = w.text;
      if (e.className !== w.kind) e.className = w.kind;
    });
  }

  #map(s, me, actors) {
    const c = $('#map'), g = c.getContext('2d'), k = c.width / SIZE.width;
    if (!this.mapArt) {
      // The floor plan, straight from the distance field.
      const { gx, gz } = SIZE, art = document.createElement('canvas');
      [art.width, art.height] = [gx, gz];
      const pen = art.getContext('2d'), img = pen.createImageData(gx, gz);
      for (let i = 0; i < gx * gz; i++) { const d = this.scenery.sdf[i]; img.data.set(d > 0.3 ? [58, 60, 62, 255] : d > 0 ? [190, 182, 160, 255] : [0, 0, 0, 0], i * 4); }
      pen.putImageData(img, 0, 0);
      this.mapArt = art;
    }
    g.clearRect(0, 0, c.width, c.height);
    g.imageSmoothingEnabled = true;
    g.drawImage(this.mapArt, 0, 0, c.width, c.height);
    const dot = (x, z, r, color) => { g.fillStyle = color; g.beginPath(); g.arc(x * k, z * k, r, 0, 7); g.fill(); };
    const label = (text, x, z, color, px = 17) => { g.font = `600 ${px}px Bahnschrift, "DIN Alternate", "Arial Narrow", sans-serif`; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = '#000'; g.strokeText(text, x * k, z * k); g.fillStyle = color; g.fillText(text, x * k, z * k); };
    for (const v of this.scenery.veins.filter((_, i) => s.veins[i] > 0)) dot(v.x, v.z, 6, '#ffae3d');
    for (const st of this.scenery.stations) dot(st.x, st.z, 7, st.what === STATION.node ? SECTOR_PAINT[st.sector] : '#7dffb0');
    [[48, 33], [22, 6.6], [74, 6.6], [18, 36.2], [79, 35.4], [48, 78.4]].forEach(([x, z], i) => label(SECTORS[i] + (i && s.power[i] < 0.1 ? ', dark' : ''), x, z, i && s.power[i] < 0.1 ? '#ff5a3c' : '#e9dfc7'));
    for (const c2 of s.loose) dot(c2.x, c2.z, 6, '#4fb8ff');
    for (const a of actors.values()) {
      if (!a.alive || a.escaped || a.mimic !== me.mimic) continue;
      const [x, z] = [a.x * k, a.z * k];
      g.save(); g.translate(x, z); g.rotate(-a.yaw);
      g.fillStyle = a.slot === s.slot ? '#fff' : a.held ? '#ff5a3c' : me.mimic ? '#b78cff' : '#9fd4ff';
      g.beginPath(); g.moveTo(0, -13); g.lineTo(8, 9); g.lineTo(0, 4); g.lineTo(-8, 9); g.fill(); g.restore();
      if (a.slot !== s.slot) label(this.name(a), a.x, a.z + 2.2, '#cfc6b1', 14);
    }
  }
}
export { LOOT };

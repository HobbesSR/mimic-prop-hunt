// What the player reads: needs, prompts, warnings, the scanner's trace and the map.
import { AWAKE, DISGUISED, FOCUS, GAS, GRIP, HELD, JOB, KINDS, KIT, KIT_RACK, LIFT, LIFT_STATE, LOOT, ORE_CAP, SEAR, STATION, STRAINS, TOOL, changingShape, yields } from './core.js';
import { HIVE, SUITS } from './gfx/models.js';
import { fateLine } from './honours.js';
import { dispatchLine, unfound, welcome } from './dispatch.js';
import { MACHINES, SECTORS, banks, list, sectorAt } from './regions.js';
import { drawMap } from './map.js';
import { Mechanism } from './mechanism.js';
import { markup, svg } from './glyphs.js';
import { Waymarks, arrange, toolWork, waymarks } from './waymarks.js';
import { NEEDS, CALL_PERIOD, atCall, bayPrompt, callAge, condition, fault, foundTool, gear, has, haul, oreRoom, peg } from './workshop.js';

const CRADLE = KINDS.findIndex((k) => k.name === 'cell cradle');
const $ = (s) => document.querySelector(s);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const aboard = (a) => Math.abs(a.x - LIFT.x) < LIFT.half && Math.abs(a.z - LIFT.z) < LIFT.half;
const holding = (a) => a.grip === GRIP.snare || a.grip === GRIP.grapple;
const sprays = (n) => `${n} spray${n === 1 ? '' : 's'}`;
/** Whether what the pump makes gets all the way to the tank. */
const filling = (s) => s.regions[5].running && !s.regions.some((r) => r.burst || r.leaking);
const shelf = (n) => (n ? `The tank holds ${sprays(n)}` : 'The tank is dry');
const away = (p, me) => Math.hypot(p.x - me.x, p.z - me.z);
/** What is in this miner's arms, in a word. */
const cargo = (m) => (m.parts ? 'kit' : m.core ? 'cell' : 'richium');
const HAULING = 'Running wears the harness. Walking doesn’t.';
const percent = (v) => `${Math.floor(v * 100)}%`;
/** Light on a hunter, from 0 to 1, that is enough to mention. Past `SEAR` it is enough to shout about. */
const DIM = 0.25;

/**
 * The line of signs under a prompt: what is wrong, and what it takes. What you have with you is filled in. At the
 * tool wall it is what the tool is for. Only fixed words go in, so it can be markup.
 */
function wanted(more, kit, m) {
  if (!more) return '';
  const sign = (icon, ink, name, have) => `<i class="need${have ? ' have' : ''}" style="--ink:${ink}">${svg(icon)}</i>${name}`;
  if (more.uses) return `For ${gear[more.uses].uses.map(([icon, name]) => sign(icon, gear[more.uses].ink, name)).join('')}`;
  const state = more.state ? `<b>${svg('broken')}${more.state}</b>` : '';
  return `${state}Needs ${more.needs.map((need) => sign(need, NEEDS[need].ink, NEEDS[need].name, has(need, kit, m))).join('')}`;
}

export class Hud {
  constructor() {
    this.root = $('#hud');
    this.mechanism = new Mechanism($('#work canvas'));
    this.text = new Map();
    this.marks = [];
    this.ways = new Waymarks($('#ways'));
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
    this.mechanism.key = null;
    this.names = names;
    $('#flares').parentElement.hidden = !(scenery.awake & AWAKE.flares);
    this.lampWas = this.litOnce = false;
    this.box = scenery.stations.find((st) => st.what === STATION.lift);
    this.cart = scenery.stations.find((st) => st.what === STATION.cart);
    this.banks = banks(scenery);
    this.refill = scenery.stations.find((st) => st.what === STATION.resupply);
    this.wall = scenery.stations.find((st) => st.what === STATION.harness);
    this.bench = scenery.stations.find((st) => st.what === STATION.bench);
    this.press = scenery.stations.find((st) => st.what === STATION.kitBench);
    this.machines = scenery.stations.filter((st) => st.what === STATION.machine);
    this.valves = scenery.stations.filter((st) => st.what === STATION.valve);
    this.gate = { x: LIFT.x, z: LIFT.z + LIFT.half };
    this.trace = { t: 9, result: null };
    this.sight = new Map();
    $('#feed').replaceChildren();
    this.radio = { lines: [], t: 0, hello: true };
    $('#dispatch').classList.remove('on');
    this.root.hidden = false;
  }
  stop() { this.root.hidden = true; }

  seek(view, history) {
    this.trace = { t: 9, result: null };
    for (const { event, age } of history) this.#readScan(event, view.snap.slot, age);
  }
  #readScan(e, self, t) {
    if (e.what === 'scanClear') this.trace = { t, result: 'clear', shiver: e.b === 1 };
    if (e.a !== self) return;
    if (e.what === 'scanStart') this.trace = { t, result: null };
    if (e.what === 'scanMimic') this.trace = { t, result: 'mimic' };
  }
  /** Hive names go by seat, so a hunter out of sight still has one. */
  absent(slot, actors) { return { slot, mimic: true, name: slot - [...actors.values()].filter((a) => !a.mimic).length }; }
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
    const line = dispatchLine(e, { ...view, stations: this.scenery.stations }, (slot) => this.name(actors.get(slot)));
    if (e.what === 'gridLost') {
      this.radio.lines.length = 0;
      this.radio.t = 0;
    }
    if (line) this.radio.lines.push(line);
    switch (e.what) {
      case 'coreTaken': this.feed(you ? 'You have a power cell' : `${who} is carrying a power cell`, 'cell'); break;
      case 'made': if (!hive) this.feed(e.b === 1 ? 'The press sent a richium to the cart' : 'The kit maker hung up a repair kit', 'good'); break;
      case 'oreBanked': this.feed(`${you ? 'You' : who} loaded ${e.b} richium`); break;
      case 'grapple': if (!you) this.feed(hive ? `${this.name(actors.get(e.b % 100))} has ${who}` : `${who} is caught. Spray it off them`, hive ? 'good' : 'bad'); break;
      case 'eaten': if (hive || !line) this.feed(`${you ? 'You were' : `${who} was`} eaten`, hive ? 'good' : 'bad'); break;
      case 'freed':
        if (e.a !== e.b) this.feed(`${e.b === self ? 'You' : this.name(actors.get(e.b))} freed ${you ? 'you' : who}`, hive ? 'bad' : 'good');
        else if (you && !snap.me.breakaway) this.feed('You slipped free', 'good');
        break;
      case 'strike': {
        // Everybody hears it. Only the three on the dial see what it did.
        if (!snap.me.contest || !you && !this.#onDial(snap, e.a)) break;
        this.blow = { t: 0.7, good: e.b > 0, mine: you, worth: e.b, hive: actors.get(e.a)?.mimic };
        break;
      }
      case 'scanMimic': case 'scanClear': case 'scanStart':
        this.#readScan(e, self, 0);
        if (e.what === 'scanMimic' && !you) this.feed(hive ? (e.b === self ? 'A scan found you' : 'A scan found one of us') : `${who} scanned a mimic`, 'bad');
        break;

      case 'blackout': this.feed(`${SECTORS[e.a]} is dark. Its cell is out`, hive ? 'good' : 'bad'); break;
      case 'sabotage': this.feed(`${this.#fixture(e.a)} ${e.b < 0 ? 'corroded through' : 'torn open'}`, hive ? 'good' : 'bad'); break;
      case 'repaired': this.feed(`${you ? 'You' : who} mended ${this.#fixture(e.b).toLowerCase().replace('the shaft', 'the Shaft')}`, hive ? 'bad' : 'good'); break;
      case 'salvaged':
        if (e.b === LOOT.empty || e.b === LOOT.core) break;
        if (e.b === LOOT.can) { if (you || !hive) this.feed(`${you ? 'You' : who} found a full can of spray`, 'good'); break; }
        this.feed(`${you ? 'You' : who} found ${e.b === LOOT.collar ? 'a pipe collar. It fits any whole pipe' : e.b === LOOT.harness ? 'a torn haul harness. The repair bench will mend it' : `a ${gear[foundTool[e.b]].name.toLowerCase()}`}`, hive ? 'bad' : 'good');
        break;
      case 'collared': this.feed(`${you ? 'You' : who} collared the ${SECTORS[e.b]} line. Gas can’t burst it`, hive ? 'bad' : 'good'); break;
      case 'kitMade': if (!hive) this.feed(you ? 'Repair kit on the rack' : `${who} made a repair kit`, 'good'); break;
      case 'kitTaken': if (you) this.feed('You have a repair kit. Drawing spray drops it', 'good'); break;
      case 'kitDropped': if (you) this.feed('You put the repair kit down'); break;
      case 'oreTaken': if (!hive) this.feed(`${you ? 'You have' : `${who} is carrying`} ${e.b} richium`, you ? 'good' : undefined); break;
      case 'oreDropped': if (!hive) this.feed(`${you ? 'You' : who} put down ${e.b} richium`); break;
      case 'rebuilt':
        if (e.b !== KIT.harness) this.feed(`${gear[e.b].name} ready at the tool wall`, 'good');
        else if (!hive) this.feed(`${you ? 'Your' : who + '’s'} harness is as good as new`, 'good');
        break;
      case 'equipped':
        if (you && e.b === KIT.harness && snap.me.wear >= 1) this.feed('Haul harness · Torn. Take it to the repair bench', 'bad');
        else if (you) this.feed(e.b ? `${gear[e.b].name} · ${gear[e.b].perk}` : 'Tool returned', 'good');
        break;
      case 'rupture':
        this.feed(`Spray line burst in ${SECTORS[e.a]} · Valve on Tab`, hive ? 'good' : 'bad');
        break;
      case 'sealed': this.feed(`${you ? 'You' : who} shut the valve in ${SECTORS[e.b]}`, hive ? 'bad' : 'good'); break;
      case 'kitLost':
        if (hive) break;
        if (e.b === KIT.harness) this.feed(`${you ? 'Your' : who + '’s'} harness tore${you ? ' · Mend it at the repair bench' : ''}`, 'bad');
        else this.feed(`${you ? 'Your' : who + '’s'} ${gear[e.b].name.toLowerCase()} corroded · At the bench`, 'bad');
        break;
      case 'sporeHit':
        if (you) this.feed(e.b ? `Root still alive · ${sprays(e.b)} to kill it` : 'Root destroyed · Gas clearing', e.b ? '' : 'good');
        break;
      case 'relight': this.feed(snap.grid ? `${SECTORS[e.a]} has its cell back` : `Cell returned in ${SECTORS[e.a]}`, hive ? 'bad' : 'good'); break;
      case 'rally': if (!hive && !you) this.feed(`${who} is calling you over`); break;
      case 'misted':
        if (you) this.feed('Caught in the mist', 'bad');
        else if (e.b === self) this.feed('Your cloud caught a hunter', 'good');
        break;
      case 'bluffed': this.feed('They believed it', 'good'); break;
      case 'hatched': this.feed('Another one hatches'); break;
      case 'resupplied':
        if (you && Math.hypot(e.x - this.refill.x, e.z - this.refill.z) > 2) this.feed('One spray from the line', 'good');
        else if (you) this.feed(e.b ? `Fuel full, and ${sprays(e.b)}. ${shelf(snap.stock)}` : 'Fuel full', 'good');
        break;
    }
  }

  /** One line at a time, long enough to read. If they pile up, the older ones no longer matter. */
  #dispatch(dt, view) {
    const r = this.radio;
    r.t -= dt;
    if (r.hello) { r.hello = false; if (view.snap.time < 5) r.lines.push(...[welcome(view), unfound(view)].filter(Boolean)); }
    if (r.lines.length > 2) r.lines.splice(0, r.lines.length - 2);
    // Nobody listens to the radio with something wrapped round them. The news waits.
    const held = view.actors.get(view.snap.slot).held > 0;
    if (!held && r.lines.length && r.t < (r.lines.length > 1 ? 1.6 : 0.4)) {
      const hive = view.actors.get(view.snap.slot).mimic, line = r.lines.shift();
      $('#dispatch').textContent = line;
      r.t = 2.4 + line.length * 0.045;
      view.events.push({ what: hive ? 'murmur' : 'radio', a: -1, b: 0, x: 0, z: 0 });
    }
    this.#class('#dispatch', 'on', r.t > 0 && !held);
  }

  /** The next action, its explanation and an optional destination. */
  #task(s, me, rescue) {
    if (me.mimic) {
      if (s.me.grip !== GRIP.open || s.me.scanned || s.me.latch >= 0) return ['', ''];
      if (s.me.job === JOB.spring) return ['Opening for the catch', 'They can still turn or get away.'];
      if (s.me.reeling) return ['Your legs are running backwards', s.me.inMist ? 'Turn or strafe out of the mist. Crossing back in starts this again.' : 'Turn or strafe to steer them away from the crew.'];
      if (s.me.seized) return ['Your legs won’t hold a line', 'You can’t grab or change shape yet. Get out of sight.'];
      if (s.me.prey >= 0 && s.me.set < 1 && s.me.cooldown <= 0) return ['Their back is open', 'Grab before they turn around.'];
      if (s.me.set >= 1 && s.me.prey >= 0) return ['Their back is open', 'Spring now or stay hidden. They might turn before you’re up.'];
      if (s.me.set < 1 && s.me.guarded && s.me.prey < 0) return ['They’re facing you', me.native ? 'Get behind them or run for shade.' : 'You can’t set this close. Get behind a miner or back off.'];
      if (s.me.job === JOB.shed) return ['Slipping out of your shell', 'You’ll run faster in the dark. Keep out of their lamps.'];
      if (s.me.job === JOB.morph) return ['Your feet are planted', 'Look around. Once it clicks, press Space to hide.'];
      if (s.me.noRoom) return ['Give your shell room', 'Take a step clear, or turn the narrow end towards cover.'];
      if (me.exposure > SEAR && !s.me.setting) return ['The light is searing you', me.native ? 'It slows you and loosens your grip. Get into the dark.' : 'It slows you and loosens your grip. Get into the dark, or fold into your shell.'];
      if (s.me.setting && s.me.tag > 0) return ['They can see your outline', 'Press Space to get away, or grab before they spray.'];
      if (s.me.set >= 1 && s.me.ringing > 0) return ['Listen twice', 'A green second step is false. Trust the Grab prompt.'];
      if (s.actors.some((a) => a.mimic && holding(a) && Math.hypot(a.x - me.x, a.z - me.z) < 12)) {
        return ['Cover the catch', 'Watch for a rescue from another angle. One spray can catch you both.'];
      }
      if (s.lift !== LIFT_STATE.waiting) return ['The lift is coming. Don’t let them board', s.grid ? 'They have to wait for it in the light. Take whoever strays.' : 'They have to wait for it in the dark, and the dark is yours.'];
      if (!s.grid) return ['The dark is yours', 'You run faster, feed faster and get over spray sooner, and more so every minute. Keep out of their lamps.'];
      if (s.me.site && !s.clouds.some(c => c.own && c.stage)) return ['Plant your spore', 'Look down to bring the green marker closer. Press G to plant. Gas eats their machines and pipes.'];
      if (s.me.calling) return ['Imitating a field case', 'Each click lights up nearby shapes. Stay shut for the last pull. Sonar stops the call.'];
      if (s.me.canSignal) return ['Make the lid worth opening', 'Press E to imitate a field case. The real ones hold a cell or a drill, and the lift needs those cells.'];
      if (s.me.job === JOB.sabotage || s.me.offer === JOB.sabotage) {
        return this.scenery.stations[s.me.focusId]?.what === STATION.strings
          ? ['Cut the string lights', 'Every bulb in the diggings goes out.']
          : ['Tear it open', 'Somebody has to bring the wrench to mend it.'];
      }
      const down = this.#down(s).filter((st) => st.what !== STATION.valve && (st.what !== STATION.machine || st.sector === 5)).sort((a, b) => away(a, me) - away(b, me))[0];
      if (down && !s.me.setting) return [`Ambush the repair in ${SECTORS[down.sector]}`, 'Someone has to come with the wrench, and their spray is away. Hide beside it.'];
      if (me.native) return ['Run bare or take a shell', 'Tap E to copy a prop. It roots you until the shell grows. A closed lid makes good bait.'];
      if (s.me.setting) {
        const tempting = KINDS[me.kind].opens && !me.used;
        return ['Listen for footsteps', tempting ? 'Wait for the last pull of your bolt. Even a miner facing you is caught then.'
          : KINDS[me.kind].opens ? 'Nobody searches an open box, so they walk straight past it. F shuts your lid.' : 'Right mouse sharpens echoes. Miners can hear the pulse.'];
      }
      return s.me.blend < 0.4 ? ['Find somewhere you belong', 'Stand beside others like you. Press Space to hide.'] : ['Set here, or stalk someone busy', 'Miners stand still while they mine and search.'];
    }
    const m = s.me;
    if (m.lamp) this.litOnce = true;
    if (m.held) return ['', ''];
    if (s.lift === LIFT_STATE.open) {
      if (aboard(me)) return ['You’re aboard', 'Cover the gate. Keep your crew free.'];
      return ['Get in the lift', 'It leaves with whoever is aboard.', this.gate];
    }
    if (s.lift === LIFT_STATE.called) return ['Hold out by the shaft', !s.grid ? 'Cover the gate with your lamps until the lift lands.' : m.charges < m.fullCharges && s.stock ? 'Refill at the cabinet, then watch the way in.' : 'There is one way in. Watch it while the lights hold.', this.gate];
    if (s.canCall) return ['Call the lift', !s.grid ? 'Hold E at the call box by the gate. Steady the needle on each contact.' : 'Hold E at the call box by the gate. You have to hold out until it lands, so go in with full cans.', this.box];
    if (m.core) return this.#deliver(s, me);
    if (m.parts) return this.#fit(s, me);
    const nearShaft = Math.hypot(me.x - LIFT.x, me.z - LIFT.z) < 13;
    if (m.ore) return ['Take the richium to the cart', `${m.harnessed ? HAULING : 'You can’t run with it. Drawing spray drops it.'} The cart is in front of the gate.`, this.cart];
    const caught = rescue || s.actors.find(a => a.held === HELD.grappled && Math.hypot(me.x - a.x, me.z - a.z) < 10);
    if (m.job === JOB.pull) return ['Pull!', 'Light on the hunter widens the gold. Use your lamp. Walk away to let go.'];
    if (caught) return [`Help ${this.name(caught)}`, m.charges ? 'Get close. Aim at the hunter and spray it off.' : 'Nothing to spray, so use your hands. Take hold and pull. The more light on the hunter, the better.'];
    if (!this.litOnce && m.light < 0.2 && m.fuel > 0) return ['Press F for your headlamp', 'It burns the fuel you run on. Switch off in the light to save it.'];
    if (me.torn && !s.shop.vise.broken) return ['Mend your harness', 'It carries nothing until you do. The repair bench is just off the trunk. Hold E there.', this.bench];
    const leak = this.valves.find((st) => s.regions[st.sector].leaking && away(st, me) < 14);
    if (leak) return ['Shut the valve', 'The tank is draining through this pipe. The cloud keeps mimics off while it lasts.', leak];
    if (m.charges === 0) {
      const tap = this.valves.filter((st) => st.sector && s.regions[st.sector].tap >= 1 && !s.regions[st.sector].burst).sort((a, b) => away(a, me) - away(b, me))[0];
      if (tap && (!s.stock || away(tap, me) < away(this.refill, me))) return ['You’re out of spray', `There’s one in the line in ${SECTORS[tap.sector]}. Fill up at the valve.`, tap];
      if (s.stock) return ['You’re out of spray', `The tank at the green cabinet has ${sprays(s.stock)}.`, this.refill];
      const pump = s.regions[5], at = this.machines.find((st) => st.sector === 5);
      return ['You’re out of spray, and the tank is dry', pump.broken ? 'The pump in Excavation is broken. Nothing fills the tank until it’s mended.'
        : 'The pump is filling the line. Keep somebody with spray beside you.', pump.running ? undefined : at];
    }
    if (m.lowFuel) return m.lamp ? ['Your lamp is dying', 'Refill at the green cabinet in the Shaft, or switch off to get a little back.', this.refill] : ['Low fuel', 'Walk with the lamp off to recover a little, or fill up at the green cabinet.', this.refill];
    const chore = this.#chore(s, me, nearShaft);
    if (chore) return chore;
    if (nearShaft && s.shop.rack[KIT.harness - 1] && s.shop.wear[KIT.harness - 1] < 1 && !s.actors.some((a) => a.alive && a.harnessed) && (!me.kit || s.time > 60)) {
      return ['Nobody has the harness', 'It takes two loads home at a run, with your hands free. By hand it’s one, at half the pace.', this.wall];
    }
    if (nearShaft && !me.kit && s.time < 18) return ['Take a tool from the wall', 'The crimper makes repair kits. The wrench uses them. Somebody should have each.', this.wall];
    if (nearShaft && s.shop.rack[KIT.drill - 1] && s.ore < s.quota && me.kit !== KIT.drill) {
      return ['A rock drill is ready', 'Take it at the wall. It cuts a whole seam while you hold E, and your eyes stay up. A pick only gets half.', this.wall];
    }
    const short = s.ore < s.quota, heap = short && s.heaps.toSorted((a, b) => away(a, me) - away(b, me))[0];
    const seam = short && this.scenery.veins.find((v, i) => yields(s.veins[i], me.kit === KIT.drill) > 0 && away(v, me) < 3);
    if (seam && (!heap || away(heap, me) > 3 || heap.lumps < ORE_CAP)) {
      return ['Cut the richium', heap && away(heap, me) < 3 ? `${heap.lumps} on the floor. ${ORE_CAP} make a full armful, or take what you have.` : `The lumps fall at your feet. ${ORE_CAP} make a full armful.`];
    }
    if (heap && away(heap, me) < 9) return ['Pick up the richium', m.harnessed ? 'Tap E. It hangs on your harness, and your hands stay free.' : 'Tap E. It takes both arms, so ask for company on the way back.', heap];
    if (s.cores < s.coresNeeded && !(me.kit === KIT.drill && short)) return s.toFind ? this.#find(s) : this.#region(s, me);
    if (heap) return ['Fetch the richium', m.harnessed ? 'Somebody left it on the floor. You have the harness for it.' : 'Somebody left it on the floor. It takes both arms.', heap];
    return ['Mine richium', 'Gold veins in the rock, mostly in Excavation and the small diggings off the back rooms.'];
  }

  /** A station by its place in the scenery, in words: "The press in Processing", "The kit bench". */
  #fixture(id) {
    const st = this.scenery.stations[id];
    return st.what === STATION.bench ? 'The repair bench' : st.what === STATION.kitBench ? 'The kit bench'
      : st.what === STATION.valve ? `The line in ${SECTORS[st.sector]}` : st.what === STATION.strings ? `The light board in ${SECTORS[st.sector]}` : `The ${MACHINES[st.sector].name.toLowerCase()} in ${SECTORS[st.sector]}`;
  }

  /** Everything broken that anybody can mend. */
  #down(s) {
    return this.scenery.stations.filter((st) => (st.what === STATION.bench ? s.shop.vise.broken : st.what === STATION.kitBench ? s.shop.press.broken
      : st.what === STATION.valve ? s.regions[st.sector].burst : st.what === STATION.strings ? s.regions[st.sector].cut : st.what === STATION.machine && s.regions[st.sector].broken));
  }

  /** What the crew wants back most: a bench, then the pump, then the line it feeds, then whatever is near. */
  #urgent(s, me, kits) {
    const bench = (st) => st.what === STATION.bench || st.what === STATION.kitBench;
    const worth = (st) => (bench(st) ? 0 : st.what === STATION.machine && st.sector === 5 ? 20 : st.what === STATION.valve && s.regions[5].running ? 45 : 90) + away(st, me);
    return this.#down(s).filter((st) => bench(st) !== kits && !(st.what === STATION.valve && s.regions[st.sector].leaking)).sort((a, b) => worth(a) - worth(b))[0];
  }

  /** What to do with a repair kit in both hands. */
  #fit(s, me) {
    const st = this.#urgent(s, me, true);
    if (!st) return ['Nothing needs that kit', 'Hang it back on the rack, or draw your spray to drop it.', this.press];
    if (me.kit !== KIT.wrench) return ['Take the kit to whoever has the wrench', 'Drawing spray drops it. Anyone can pick it up again.', this.actorWith(s, KIT.wrench) ?? this.wall];
    return [`Mend ${this.#name(st)}`, `${st.what === STATION.machine ? MACHINES[st.sector].gives : 'You can’t hold spray with a kit in your hands.'} Bring somebody who can spray.`, st];
  }
  #name(st) { return this.#fixture(this.scenery.stations.indexOf(st)).replace('The ', 'the '); }
  actorWith(s, kit) { return s.actors.find((a) => !a.mimic && a.alive && !a.escaped && a.kit === kit && a.slot !== s.slot); }

  /** What this miner's tool owes the rest of the crew. */
  #chore(s, me, nearShaft) {
    const hands = this.#urgent(s, me, false), kits = this.#urgent(s, me, true);
    if (me.kit === KIT.wrench) {
      if (hands) return [`Mend ${this.#name(hands)}`, 'This one takes the wrench alone.', hands];
      if (!kits) return null;
      const near = s.kits.toSorted((a, b) => away(a, me) - away(b, me))[0];
      if (near && (!s.shop.kits || away(near, me) < away(this.press, me))) return ['Pick up the repair kit', `It’s for ${this.#name(kits)}.`, { ...near, kit: true }];
      if (s.shop.kits) return ['Take a repair kit', `It’s for ${this.#name(kits)}. The kits hang at the kit bench.`, this.press];
      return ['The crew is out of repair kits', this.actorWith(s, KIT.crimper) ? 'Whoever has the crimper can make one.' : 'Swap to the crimper at the wall and make one.', this.press];
    }
    if (me.kit === KIT.crimper && !s.shop.press.broken && s.shop.kits < KIT_RACK && (nearShaft || kits && !s.shop.kits)) {
      return ['Make a repair kit', `Match the leads at the kit bench. ${s.shop.kits} of ${KIT_RACK} on the rack.`, this.press];
    }
    if (nearShaft && s.shop.bench && !s.shop.vise.broken) return [`Mend the ${gear[s.shop.bench].name.toLowerCase()}`, 'Match the leads at the bench. Any tool will do, or none.', this.bench];
    const dry = kits?.sector === 5 && s.stock < 6;
    if (nearShaft && (hands || dry) && !this.actorWith(s, KIT.wrench) && s.shop.rack[KIT.wrench - 1]) return [`${cap(this.#name(hands ?? kits))} is broken`, 'Nobody has the wrench. Take it from the wall.', this.wall];
    return null;
  }

  /** Where the cell in this miner's hands belongs. */
  #deliver(s, me) {
    const m = s.me, dark = SECTORS.findIndex((_, i) => i && !s.regions[i].cell && i === sectorAt(this.scenery, me.x, me.z));
    if (s.cores < s.coresNeeded) return [`Take the cell${m.cells > 1 ? 's' : ''} to the lift`, `${dark > 0 && s.grid ? `Or light ${SECTORS[dark]} with it. ` : ''}Its sockets are on the wall behind the cage. ${m.harnessed ? HAULING : 'It’s too heavy to run with. Drawing spray drops it.'}`, this.banks.toSorted((a, b) => away(a, me) - away(b, me))[0]];
    return ['The lift has all its cells', 'Light a dark region with this one, or put it down.'];
  }

  /** The lift is short of cells nobody has seen. */
  #find(s) {
    return [`Find ${s.toFind === 1 ? 'a power cell' : `${s.toFind} power cells`}`, 'They’re under shut lids. A double click means a cell or a drill, or a mimic. Leave the lamps burning until you have them.'];
  }

  /** Every cell is accounted for, and the last of them are lighting somebody's way. */
  #region(s, me) {
    const here = sectorAt(this.scenery, me.x, me.z), at = s.regions[here];
    if (here && at.cell) return ['Pull the cell from its cradle', !s.grid ? 'Look for the blue glow.' : 'It glows blue. The lights here go with it.'];
    const left = SECTORS.filter((_, i) => i && s.regions[i].cell);
    return left.length ? ['Bring the lift its cells', `${left.length > 1 ? `There’s one in ${list(left)}` : `Only ${left[0]} has one`}. Hold Tab for the way.`]
      : ['Bring the last cells to the lift', 'They’re all out of their cradles. Find any that were dropped, or search for a spare.'];
  }

  #prompt(s, me, rescue, bud) {
    const m = s.me;
    if (me.mimic) {
      if (m.grip !== GRIP.open || m.reeling) return null;
      // Changing shape takes longer the more light there is on the body.
      const slowed = m.light > DIM ? ' · Slow in this light' : '';
      if (m.job === JOB.shed) return ['', `Shedding shell${slowed}`, m.jobT];
      if (m.job === JOB.morph && me.morph) {
        const name = KINDS[me.morph.kind].says;
        return ['', `Growing ${me.morph.used ? 'open ' : ''}${name}${slowed}`, m.jobT];
      }
      if (m.job === JOB.sabotage) return ['E', 'Tearing it open', m.jobT];
      if (m.job === JOB.spring) return ['', 'Springing', m.jobT];
      if (m.latch >= 0) return null;
      if (m.prey >= 0) {
        if (m.cooldown > 0) return ['', `Grab in ${(Math.ceil(m.cooldown * 10) / 10).toFixed(1)} s`, 0];
        return ['Left mouse', m.set >= 1 ? 'Spring at their back' : 'Grab', 0];
      }
      if (m.breakaway > 0) return ['', 'Wait to grab', m.breakaway];
      if (m.canSignal && !m.scanned) {
        if (!m.calling) return ['E', 'Imitate an amber case', 0];
        const own = s.actors.find((a) => a.slot === s.slot);
        const source = atCall(s, own);
        if (source) {
          const age = callAge(s, source);
          const next = age < 0.8 ? 'Calling' : `Call in ${Math.ceil(CALL_PERIOD - age)} s`;
          return ['E', `Silence · ${next}`, age / CALL_PERIOD];
        }
      }
      if (m.set >= 1) return null;
      if (m.set > 0 && m.set < 1) return m.setting ? ['', `Folding away${slowed}`, m.set] : ['', `Unfolding${slowed}`, 1 - m.set];
      if (m.guarded) return ['', 'Circle behind them', 0];
      if (m.offer === JOB.morph) {
        const p = this.scenery.props[m.focusId], used = !!s.used[m.focusId];
        return ['E', `Copy the ${used ? 'open ' : ''}${KINDS[p.kind].says}`, 0];
      }
      if (m.offer === JOB.sabotage) return ['E', 'Hold to tear it open', 0];
      return m.focus === FOCUS.prop && this.scenery.props[m.focusId]?.kind === CRADLE ? ['', 'You can’t copy a cradle', 0] : null;
    }
    if (m.job === JOB.scan) return ['Right mouse', 'Keep facing it', m.jobT];
    const busy = { [JOB.search]: this.#prop(s, m.work?.id)?.kind === CRADLE ? 'Pulling the cell' : 'Searching', [JOB.seat]: 'Seating the cell', [JOB.assemble]: 'Making a repair kit', [JOB.repair]: 'Mending', [JOB.fit]: 'Fitting the collar', [JOB.mine]: me.kit === KIT.drill ? 'Drilling' : 'Mining', [JOB.uproot]: 'Digging out the root', [JOB.resupply]: 'Refilling', [JOB.deposit]: 'Loading the cart', [JOB.callLift]: 'Calling the lift' }[m.job];
    if (busy) return ['E', busy, m.jobT];
    if (m.job === JOB.draw) return ['', 'Drawing · Hold left mouse to spray', m.jobT];
    if (bud && m.job === JOB.spray) return ['', 'Spray cycling', m.jobT];
    if (m.breakaway > 0 || m.job === JOB.pull) return null;
    if (!m.charges && m.offer === JOB.pull) return ['E', 'Take hold and pull', 0];
    if (rescue && m.job !== JOB.spray) {
      const name = this.name(rescue);
      if (!m.charges) {
        if (m.flares && m.lowFuel) return ['G', 'Flare to slow the grip', 0];
        return m.lamp ? ['', 'Keep the beam on the hunter', 0] : ['F', 'Light slows the grip', 0];
      }
      if (me.tool !== TOOL.spray) return ['R', `${m.laden ? `Drop ${cargo(m)} & draw` : 'Draw spray'} to free ${name}`, 0];
      const extra = bud ? (bud.stage === 1 ? ' · Kill root' : ' · Shrink spore') : '';
      return ['Left mouse', `Free ${name}${extra}`, 0];
    }
    if (m.guarding) {
      if (!m.charges) return ['', 'Keep facing it', 0];
      if (me.tool !== TOOL.spray) return ['R', m.laden ? `Drop the ${cargo(m)} & draw spray` : 'Draw spray · Keep facing it', 0];
      return ['Left mouse', 'Spray or keep facing it', 0];
    }
    if (m.focus === FOCUS.core) return m.laden ? null : oreRoom(m) < ORE_CAP ? ['', 'Both hooks are full', 0] : ['E', 'Pick up the cell', 0];
    if (m.focus === FOCUS.kit) return m.laden ? null : ['E', 'Pick up the repair kit', 0];
    if (m.focus === FOCUS.heap) {
      const lumps = s.heaps[m.focusId]?.lumps ?? 0, room = oreRoom(m);
      if (room <= 0) return ['', m.harnessed && !m.parts ? 'Both hooks are full' : 'Your arms are full', 0];
      return ['E', `Pick up ${Math.min(lumps, room)} ${m.ore ? 'more ' : ''}richium`, 0];
    }
    if (bud && !m.laden && (!m.offer || me.pitch < -0.42)) {
      const label = bud.stage === 1 ? 'Kill the root' : `Shrink spore · ${sprays(bud.stage)} to kill`;
      if (!m.charges) return ['', `Spore · Need ${sprays(bud.stage)}`, 0];
      return me.tool === TOOL.spray ? ['Left mouse', label, 0] : ['R', `Draw spray · Stage ${bud.stage} spore`, 0];
    }
    if (m.focus === FOCUS.prop) {
      const p = this.#prop(s, m.focusId);
      if (!p) return null;
      const used = m.focusId >= DISGUISED ? p.used : s.used[m.focusId];
      // The same words whatever is really standing there.
      const canScan = m.scan === m.focusId && !s.cleared.some((c) => c.handle === m.focusId);
      if (p.tag > 0) return ['', 'Mimic · Keep facing it', 0];
      if (p.kind === CRADLE) {
        const home = sectorAt(this.scenery, p.x, p.z) === 0;
        if (m.offer === JOB.seat) return ['E', home ? 'Seat the cell for the lift' : s.grid ? 'Seat the cell and light this region' : 'Seat the cell. No grid, no lights', 0];
        if (m.offer) return ['E', home ? 'Take the cell back out' : 'Pull the cell. The lights here go with it', 0];
        return ['', used ? 'Empty cradle · Takes a cell' : home && s.lift ? 'The lift has hold of it' : home && m.core ? 'This one’s full. Find an empty socket'
          : m.laden ? 'Your hands are full' : 'Both hooks are full', 0];
      }
      if (m.offer) {
        const hint = canScan ? ' · Right mouse to scan' : '';
        if (atCall(s, p)) return ['E', `Search amber case${hint}`, 0];
        return ['E', `Search the ${KINDS[p.kind].says}${hint}`, 0];
      }
      if (!KINDS[p.kind].opens) return null;
      return ['', used ? 'Already empty' : `Your hands are full${canScan ? ' · Right mouse to scan' : ''}`, 0];
    }
    if (m.focus === FOCUS.vein) return m.offer ? ['E', me.kit === KIT.drill ? 'Hold to drill' : 'Hold to mine', 0] : m.laden ? ['', 'Your hands are full', 0] : ['', 'Too deep for a pick', 0, { needs: ['drill'] }];
    if (m.focus === FOCUS.root) return m.offer ? ['E', 'Hold to dig out the root', 0] : null;
    if (m.focus === FOCUS.station) {
      const st = this.scenery.stations[m.focusId];
      if (st.what === STATION.valve) {
        const pipe = s.regions[st.sector], wrong = fault(st, s);
        if (m.offer === JOB.seal) return ['E', me.kit === KIT.wrench ? 'Half turn with the wrench' : 'Hold to shut the valve', 0, wrong];
        if (m.offer === JOB.repair) return ['E', 'Hold to mend the pipe · Uses the kit', 0, wrong];
        if (m.offer === JOB.fit) return ['E', 'Hold to fit a collar · Gas can’t burst it after', 0];
        if (m.offer === JOB.resupply) return ['E', 'Fill one spray from the line', 0];
        if (pipe.leaking) return ['', `Put down the ${cargo(m)} to shut this valve`, 0, wrong];
        if (pipe.burst) return ['', 'Spray pipe', 0, wrong];
        const line = pipe.collar ? 'Collared' : pipe.rust > 0.02 ? `Pipe ${percent(1 - pipe.rust)}` : 'Pipe sound';
        return ['', st.sector ? `${line} · ${pipe.tap >= 1 ? 'A spray in the tap' : `Tap ${percent(pipe.tap)} full`}` : line, 0];
      }
      if (st.what === STATION.strings) {
        const { cut, lit } = s.regions[st.sector];
        if (m.offer === JOB.repair) return ['E', 'Hold to mend the string lights · Uses the kit', 0, fault(st, s)];
        return ['', cut ? 'String lights' : lit ? 'The string lights run from here' : 'No power in the string lights', 0, fault(st, s)];
      }
      if (peg[st.what] || st.what === STATION.bench || st.what === STATION.kitBench) {
        if (peg[st.what] ? m.core || m.ore : m.laden && !m.parts) return ['', `Put down the ${cargo(m)} first`, 0];
        return bayPrompt(st.what, s.shop, { kit: me.kit, parts: m.parts, wear: m.wear, ready: m.offer === JOB.rebuild });
      }
      if (m.offer === JOB.repair) return ['E', `Hold to mend the ${MACHINES[st.sector].name.toLowerCase()} · Uses the kit`, 0, fault(st, s)];
      if (m.offer === JOB.callLift && !s.grid) return ['E', 'Hold to call the lift', 0];
      if (m.offer === JOB.resupply && !s.grid) return ['E', s.stock ? 'Pump by hand · One spray per refill' : 'Refill fuel · The tank is dry', 0];
      if (m.offer) return ['E', { [JOB.deposit]: `Load ${m.ore} richium into the cart`, [JOB.callLift]: 'Hold to call the lift', [JOB.resupply]: m.charges < m.fullCharges ? s.stock ? `Hold to refill. ${shelf(s.stock)}` : 'Hold to refill fuel. The tank is dry' : 'Hold to refill fuel' }[m.offer], 0];
      if (st.what === STATION.lift) {
        if (s.lift === LIFT_STATE.open) return ['', 'Gate open', 0];
        if (s.lift === LIFT_STATE.called) return ['', 'On its way', 0];
        const cores = s.coresNeeded - s.cores, ore = s.quota - s.ore;
        const needs = [];
        if (cores > 0) needs.push(`${cores} more cell${cores === 1 ? '' : 's'}${s.toFind ? ` (${s.toFind} still under lids)` : ''}`);
        if (ore > 0) needs.push(`${ore} more richium`);
        return needs.length ? ['', `Needs ${needs.join(', ')}`, 0] : null;
      }
      if (st.what === STATION.cart) return ['', `Ore cart · ${s.ore} of ${s.quota} richium`, 0];
      if (st.what === STATION.resupply) return ['', m.charges < m.fullCharges ? (s.regions[5].running ? 'The tank is dry. The pump is filling the line' : 'The tank is dry, and the pump has stopped') : 'You’re fully stocked', 0];
      const at = s.regions[st.sector];
      const { name, does, gives } = MACHINES[st.sector];
      if (at.broken) return ['', `${name} · ${does}`, 0, fault(st, s)];
      if (st.sector === 1) return ['', at.done < 1 ? `Press · ${percent(1 - at.done)} of its hopper left` : 'Press · Its hopper is empty', 0];
      return ['', `${name} · ${gives}`, 0];
    }
    return null;
  }

  /** `watch` is who a dead player is looking at. */
  update(dt, view, renderer, watch) {
    const { snap: s, actors } = view, me = actors.get(s.slot);
    if (!me) return;
    for (const e of view.events) this.react(e, view);
    this.#dispatch(dt, view);
    const m = s.me, alive = me.alive && !me.escaped;
    const working = alive && m.work && !s.outcome;
    this.root.className = me.mimic ? 'mimic' : !me.alive ? 'miner dead' : working ? 'miner working' : 'miner';
    if (working) this.mechanism.draw(m.work, this.#workName(s), m.charges > 0 && me.tool !== TOOL.spray && !m.laden, me.kit);

    const live = s.grid > 0;
    const leaks = s.regions.filter(r => r.leaking).length;
    this.#say('#clock', s.lift === LIFT_STATE.called ? `Lift in ${Math.ceil(s.liftT)}` : s.lift === LIFT_STATE.open ? `Leaving in ${Math.ceil(s.liftT)}`
      : s.grid ? `Grid ${Math.ceil(s.grid * 100)}%` : 'Grid down');
    this.#class('#power', 'live', live);
    this.#class('#power', 'low', s.grid < 0.25);
    $('#reserve').hidden = !live;
    $('#reserve').style.setProperty('--charge', `${Math.min(1, s.grid) * 100}%`);
    this.#say('#leaks', leaks ? `${leaks} leak${leaks === 1 ? '' : 's'}` : '');
    this.#class('#clock', 'late', s.lift === LIFT_STATE.waiting ? s.grid < 0.25 : s.lift === LIFT_STATE.open);
    this.#class('#clock', 'draining', live && s.drain >= 1.65);
    // A hold has that corner of the screen to itself.
    this.#say('#fault', m.held || m.grip !== GRIP.open ? '' : !s.grid ? `Every lamp is out · ${me.mimic ? 'You’re getting stronger' : 'Hunters get stronger'}` : '');
    const pips = (n, of) => `<span class="pips">${Array.from({ length: of }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;
    this.#say('#cores', `Cells ${pips(s.cores, s.coresNeeded)}`, true);
    this.#say('#ore', `Richium ${s.ore} of ${s.quota}`);
    const rescue = s.actors.find(a => a.sprayRescue);
    const bud = s.clouds.find(c => c.inCone);
    const [main, note, target] = alive ? this.#task(s, me, rescue) : ['', ''];
    this.#say('#task-main', main);
    this.#say('#task-note', note);

    const p = alive && !m.held ? this.#prompt(s, me, rescue, bud) : null;
    this.#class('#prompt', 'on', p);
    this.#class('#prompt', 'spore', !me.mimic && bud);
    this.#class('#prompt', 'breakaway', me.mimic && m.breakaway > 0 && m.job === JOB.none);
    const changing = changingShape(m.job) || (m.set > 0 && m.set < 1 && !p?.[0]);
    this.#class('#prompt', 'copy', me.mimic && (changing || m.offer === JOB.morph || m.canSignal && p?.[0] === 'E'));
    if (p) {
      $('#prompt kbd').hidden = !p[0];
      this.#say('#prompt kbd', p[0]);
      this.#say('#prompt span', p[1] ?? '');
      this.#say('#prompt div', wanted(p[3], me.kit, m), true);
      $('#prompt i').style.scale = `${p[2]} 1`;
    }
    $('#cross').hidden = !alive || m.held === HELD.grappled || m.grip !== GRIP.open
      || (me.mimic && m.set > 0.5 && m.prey < 0);
    this.#class('#cross', 'hot', p?.[0] && !me.mimic);
    this.#class('#cross', 'prey', me.mimic && m.prey >= 0 && m.cooldown <= 0 && m.grip === GRIP.open);
    this.#burn(m, me, alive);

    if (me.mimic) {
      this.#say('#shape', me.native ? STRAINS[me.strain] : cap(KINDS[me.kind].says) + (me.used ? ', opened' : ''));
      $('#blend').hidden = $('#sonar').hidden = me.native;
      // The darker it is, the faster it goes.
      $('#dark').hidden = m.set >= 1 || !alive;
      $('#dark').style.setProperty('--v', 1 - me.exposure);
      $('#blend').style.setProperty('--v', m.blend);
      $('#sonar').style.setProperty('--v', 1 - m.sonar);
      $('#incubate').hidden = !live || me.native;
      $('#incubate').style.setProperty('--v', m.incubation);
      const roots = s.clouds.filter(c => c.own && c.stage);
      const mature = roots.filter(c => c.stage === 3).length;
      this.#say('#roots', roots.length > 1 ? `${roots.length} roots · ${mature} mature`
        : roots.length ? `1 root · Stage ${roots[0].stage}` : '');
      let bud = '';
      if (live && m.set >= 1) {
        if (m.site) bud = roots.length ? 'G · Plant another spore' : 'G · Plant spore';
        else if (m.incubation >= 1) bud = 'Aim at clear ground';
        else bud = 'Getting up loses this bud';
      }
      this.#say('#bud', bud);
      const ringing = m.ringing > 0 && !m.repelled && m.grip === GRIP.open;
      $('#ringing').hidden = !ringing;
      if (ringing) this.#say('#ringing', `False echoes · ${Math.ceil(m.ringing)}s`);
      const lid = !me.native && KINDS[me.kind].opens;
      let state = m.seen ? 'Someone is watching you' : 'Space to hide · R to shed';
      if (m.tag > 0) state = `Marked for ${Math.ceil(m.tag)}s`;
      else if (m.seized) state = 'Can’t grab, copy or set';
      else if (m.grip !== GRIP.open) state = '';
      else if (m.job === JOB.spring) state = 'Committed to the spring';
      else if (m.set >= 1) state = `${m.still ? 'Still' : 'Settling · Your shell may shiver'}${lid ? ` · F to ${me.used ? 'shut' : 'open'}` : m.still ? ' · Space to get up' : ''}`;
      else if (changingShape(m.job)) state = 'Rooted · Spray interrupts';
      else if (m.guarded) state = me.native ? 'Bare · Circle behind' : 'Too close to set';
      else if (m.noRoom) state = 'No room to set';
      else if (m.setting) state = 'Space to cancel';
      else if (m.set > 0) state = 'Space to fold again';
      else if (lid && !m.seen) state = `Space to hide · F to ${me.used ? 'shut' : 'open'} your lid`;
      else if (me.native && !m.seen) state = me.exposure > DIM ? 'Bare · Light bites harder' : 'Bare · Fast in the dark';
      this.#say('#state', state);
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
      this.#class('#fuel', 'low', m.lowFuel);
      this.#class('#fuel', 'burning', m.lamp);
      let lamp = m.lamp ? 'Lamp on' : 'Lamp off';
      if (m.lamp && m.lowFuel) lamp = 'Lamp low · Switch off';
      else if (!m.lamp && m.belowSpare && !m.held) lamp = me.sprint ? 'Lamp off · Walk for fuel' : 'Lamp off · Recovering';
      this.#say('#lamp span', lamp);
      this.#class('#lamp', 'low', m.lamp && m.lowFuel);
      if (this.lampWas && !m.lamp && m.fuel < 1) this.feed('Your lamp is out of fuel', 'bad');
      this.lampWas = m.lamp;
      this.#say('#charges', pips(m.charges, Math.max(m.fullCharges, m.charges)), true);
      this.#spray(m, me);
      this.#say('#stock', `${s.stock ? sprays(s.stock) : 'Dry'}${filling(s) ? '' : ' · Not filling'}`);
      this.#say('#flares', String(m.flares));
      const wears = this.scenery.awake & AWAKE.toolWear && me.kit && me.kit !== KIT.wrench;
      this.#say('#specialist', me.kit ? `${svg(gear[me.kit].icon)}${gear[me.kit].name}${wears || me.kit === KIT.harness && m.wear > 0.01 ? ` · ${condition(m.wear)}` : ''}` : '', true);
      $('#specialist').style.color = me.torn ? '#ff8a5c' : gear[me.kit]?.ink ?? '';
      const work = me.kit && toolWork(s, this.scenery, me);
      this.#say('#tool-use', work ? (work.icon ? svg(work.icon) : '') + work.line : '', true);
      this.#say('#fumes', m.gas > 0.02 ? (wears ? 'Gas corroding your tool' : 'Gas · Suit sealed') : '');
      this.#say('#carry', m.parts ? `${svg('kit')}Carrying a repair kit` : (m.core ? svg('cell') : '') + (m.ore ? svg('heap') : '')
        + (m.harnessed ? (m.core || m.ore ? `On your harness: ${haul(m)}` : '') : m.core ? 'Power cell · Too heavy to run' : m.ore ? `${m.ore} richium · Too heavy to run` : ''), true);
      $('#carry').style.color = m.parts ? NEEDS.kit.ink : '';
      this.#class('#breath', 'on', false);
    }
    this.#alarm(s, me, alive);
    this.#tug(dt, s, me, alive, view.lead);
    this.#scanner(dt, s, me);
    this.#labels(s, me, actors, renderer, target);
    this.#waymarks(dt, s, me, renderer, target);

    this.#class('#after', 'watching', watch?.name);
    this.#class('#after', 'on', !me.alive && !me.mimic);
    this.#class('#after .keys', 'off', s.outcome > 0);
    if (!me.alive) {
      const crew = [...actors.values()].some((a) => !a.mimic && a.alive && !a.human && !a.held);
      this.#say('#after-note', m.fate ? fateLine(m.fate, (slot) => this.name(actors.get(slot) ?? this.absent(slot, actors))) : '');
      this.#say('#after-watch', watch?.name ? `Watching ${watch.name}. Click for someone else.` : '');
      this.#say('#after .keys', `${crew ? '<span><kbd>1</kbd> Wake up as another miner</span>' : ''}<span><kbd>2</kbd> Join the hive</span>`, true);
    }
    this.#class('#map', 'on', this.mapOn);
    if (this.mapOn) drawMap($('#map'), this.scenery, s, me, actors, (a) => this.name(a), renderer.air.texture);
  }

  /** Eyes and hands can be on different props. Both see the same disguise. */
  #prop(s, id) {
    return id >= DISGUISED ? s.disguised.find((d) => d.handle === id) : this.scenery.props[id];
  }

  #workName(s) {
    const m = s.me;
    if (m.job === JOB.search || m.job === JOB.seat) return KINDS[this.#prop(s, m.work.id).kind].says;
    if (m.job === JOB.mine) return `Richium · ${yields(s.veins[m.work.id], false)} loose`;
    if (m.job === JOB.resupply) return 'Resupply';
    if (m.job === JOB.callLift) return 'Call lift';
    if (m.job === JOB.rebuild) return gear[s.shop.bench]?.name ?? 'Repair bench';
    if (m.job === JOB.assemble) return 'Repair kit';
    const st = this.scenery.stations[m.work.id];
    if (m.job === JOB.repair && st.what !== STATION.machine && st.what !== STATION.valve) return this.#fixture(m.work.id).slice(4);
    if (m.job === JOB.repair || m.job === JOB.seal || m.job === JOB.fit) return SECTORS[st.sector];
    return MACHINES[st.sector].name;
  }

  /** What is hurting a hunter: repellent, in stages, or else however much light is on its skin. */
  #burn(m, me, alive) {
    const gauge = $('#burn'), sprayed = m.repelled > 0, light = me.exposure ?? 0;
    gauge.hidden = !alive || !me.mimic || (sprayed ? m.grip !== GRIP.open : light < 0.06 || m.set >= 1);
    if (gauge.hidden) return;
    let label;
    if (sprayed) label = m.reeling ? 'Sprayed · Reeling' : m.seized ? 'Sprayed · Stumbling' : 'Spray wearing off';
    else if (holding(m)) label = 'Light slows your grip';
    else if (m.setting) label = 'Folding out of the light';
    else label = light > SEAR ? 'Searing light' : light > DIM ? 'In the light · Slowed' : 'Dim light';
    this.#say('#burn span', label);
    this.#class('#burn', 'sprayed', sprayed);
    this.#class('#burn', 'locked', !sprayed && light > SEAR);
    $('#burn i').style.scale = `${sprayed ? m.repelled : light} 1`;
  }

  #spray(m, me) {
    let state = 'Ready';
    if (m.held === HELD.grappled) state = 'Pinned';
    else if (m.job === JOB.spray) state = 'Cycling';
    else if (!m.charges) state = 'Empty';
    else if (m.job === JOB.draw) state = 'Drawing…';
    else if (me.tool !== TOOL.spray) state = `<kbd>R</kbd> ${m.laden ? 'Drop & draw' : 'Draw'}`;
    this.#say('#can', state, true);
    this.#class('#can', 'ready', state === 'Ready');
  }

  /** Whether this player is pulling at, held by or holding the same catch as you. */
  #onDial({ me, slot, actors }, other) {
    const caught = me.held ? slot : me.grip ? actors.find((a) => a.slot === slot)?.partner : null;
    const o = actors.find((a) => a.slot === other);
    return !!o && (o.job === JOB.pull || o.slot === me.heldBy || o.partner === caught || o.mimic);
  }

  /** The contest over somebody caught. The needle shown is where it will be when a press gets there. */
  #tug(dt, s, me, alive, lead = 0) {
    const c = alive ? s.me.contest : null, blow = this.blow;
    this.#class('#tug', 'on', c);
    if (blow && (blow.t -= dt) <= 0) this.blow = null;
    if (!c) return void (this.blow = null);
    const hive = me.mimic, caught = !!s.me.held;
    const x = Math.min(1, c.needle + c.rate * lead), at = (v) => `${(c.back ? 1 - v : v) * 100}%`;
    const lit = x >= c.from && x <= c.to, mine = x >= c.rest && lit !== hive;
    const place = (sel, from, to) => {
      const { style } = $(sel);
      [style.left, style.width] = [c.back ? at(to) : at(from), `${(to - from) * 100}%`];
    };
    place('#tug em', 0, c.rest);
    place('#tug b', c.from, c.to);
    $('#tug i').style.left = at(x);
    $('#tug').style.setProperty('--free', `${(1 - c.hold) * 100}%`);
    this.#class('#tug', 'hive', hive);
    this.#class('#tug', 'caught', caught);
    this.#class('#tug', 'struck', c.struck);
    this.#class('#tug', 'now', mine && !c.struck);
    // Good and bad for whoever is looking.
    const well = blow && blow.good === (blow.hive === hive);
    this.#class('#tug', 'good', blow && well);
    this.#class('#tug', 'bad', blow && !well);
    this.#say('#tug p', caught ? 'They’re pulling you out' : hive ? 'Hold on to your catch' : 'Pull them free');
    this.#say('#tug strong', blow?.mine ? (!blow.good ? (hive ? 'The light burns. Your grip slips' : 'Wrong moment. It grips tighter') : blow.worth > 0.85 ? 'Dead centre!' : blow.worth > 0.65 ? 'Good' : 'Just caught it')
      : blow ? (blow.hive ? (blow.good ? 'The hunter clenches' : 'The hunter slips') : (blow.good ? 'A good heave' : 'A bad heave'))
      : caught ? 'Gold is your crew’s. Light on the hunter widens it' : c.struck ? 'Wait for the next swing' : `Tap E in the ${hive ? 'violet' : 'gold'}`);
  }

  #alarm(s, me, alive) {
    const m = s.me;
    let a = null;
    const escaping = alive && !me.mimic && m.breakaway > 0;
    if (escaping) a = ['Get clear!', '', m.breakaway];
    if (alive && m.held === HELD.snared) {
      const left = 1 - m.squeeze;
      if (m.job === JOB.spray) a = ['Trigger down', '', left];
      else if (!m.charges) a = ['No spray!', 'Get behind rock or a locker', left];
      else if (m.job === JOB.draw) a = ['Drawing spray', 'Hold left mouse!', left];
      else if (me.tool !== TOOL.spray) a = ['Draw spray!', 'R + hold left mouse', left];
      else a = ['Spray it!', 'Left mouse, before it pulls you in', left];
    }
    if (alive && m.held === HELD.grappled) a = ['Held fast', 'A teammate can spray it off or pull you out', 1 - m.squeeze];
    if (alive && m.grip === GRIP.snare) a = ['Pulling them in', '', m.gripT];
    if (alive && m.grip === GRIP.grapple) a = m.contest ? ['Feeding slowly', 'You can’t eat well and hold on', m.gripT] : ['Feeding', 'Watch for rescuers', m.gripT];
    if (alive && m.grip === GRIP.digest) a = ['Digesting', '', m.gripT];
    const touched = alive && me.mimic && m.latch >= 0;
    if (touched) a = ['Hands on the latch', m.latch >= 0.8 ? 'Last pull. Stay still!' : 'Wait for the bolt to slide free', m.latch];
    this.#class('#alarm', 'on', a);
    this.#class('#alarm', 'breakaway', escaping);
    this.#class('#alarm', 'committed', touched || m.grip !== GRIP.open || m.held === HELD.grappled);
    if (!a) return;
    this.#say('#alarm-main', a[0]);
    this.#say('#alarm-note', a[1]);
    $('#alarm i').style.scale = `${a[2]} 1`;
  }

  #scanner(dt, s, me) {
    const t = this.trace, busy = s.me.job === JOB.scan;
    $('#trace').hidden = !!s.me.held || !!s.me.work;
    if (s.me.held || s.me.work) t.result = null;
    t.t += dt;
    const on = !me.mimic && me.alive && (busy || (t.result && t.t < 2.2));
    this.#class('#trace', 'on', on);
    if (!on) return;
    this.#class('#trace', 'found', !busy && t.result === 'mimic');
    this.#say('#trace p', busy ? 'Scanning' : t.result === 'mimic' ? 'Mimic' : 'Clear');
    const c = $('#trace canvas'), g = c.getContext('2d'), now = performance.now() / 1000;
    g.clearRect(0, 0, c.width, c.height);
    const ink = !busy && t.result === 'mimic' ? '#ff6748' : '#7dffb0';
    g.fillStyle = ink;
    g.globalAlpha = 0.14;
    for (let x = 10; x < c.width; x += 20) g.fillRect(x, 0, 1, c.height);
    for (let y = 15; y < c.height; y += 20) g.fillRect(0, y, c.width, 1);
    if (busy) {
      const head = s.me.jobT * c.width;
      const trail = g.createLinearGradient(head - 55, 0, head, 0);
      trail.addColorStop(0, '#7dffb000');
      trail.addColorStop(1, ink);
      g.fillStyle = trail;
      g.fillRect(head - 55, 0, 55, c.height);
      g.globalAlpha = 0.8;
      g.fillStyle = '#ffbc55';
      g.fillRect(head, 0, 2, c.height);
    }
    g.globalAlpha = 1;
    g.strokeStyle = ink;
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

  #labels(s, me, actors, renderer, target) {
    const want = [];
    const add = (x, y, z, text, kind = '', progress, badge) => {
      const p = renderer.project(x, y, z);
      if (p) want.push({ ...p, text, kind, progress, badge });
    };
    const blind = me.mimic && s.me.set > 0.4;
    if (me.mimic && s.me.site && !s.me.scanned && s.me.latch < 0) {
      const { x, z } = s.me.site;
      const range = Math.hypot(x - me.x, z - me.z).toFixed(1);
      add(x, 0.04, z, `G · ${range} m`, 'seed');
    }
    for (const c of s.clouds) {
      if (c.kind !== GAS.spore || !c.stage || Math.hypot(c.x - me.x, c.z - me.z) > 7) continue;
      if (!me.mimic && !c.inCone || renderer.game.reach(me.x, me.z, c.x, c.z) < 0.95) continue;
      add(c.x, 0.38 + c.stage * 0.2, c.z, (c.own ? 'Yours ' : '') + '●'.repeat(c.stage), me.mimic ? 'kin' : 'call');
    }
    for (const a of actors.values()) {
      if (a.slot === s.slot || !a.alive || a.escaped) continue;
      const d = Math.round(Math.hypot(a.x - me.x, a.z - me.z));
      const { x, z } = a.mimic ? a : renderer.crew.position(a.slot);
      if (!me.mimic && !a.mimic) {
        if (a.held === HELD.grappled) add(x, 1.7, z, `${this.name(a)}, ${d} m`, 'help');
        else if (d < 16 && renderer.game.reach(me.x, me.z, a.x, a.z) > 0.95) {
          const tool = gear[a.kit];
          add(x, 2.05, z, tool ? `${this.name(a)} · ${tool.short}` : this.name(a), '', undefined, tool);
        }
      } else if (me.mimic && a.mimic) {
        if (holding(a)) {
          const action = a.grip === GRIP.snare ? 'Snaring' : 'Feeding';
          add(a.x, 1.65, a.z, `${this.name(a)} · ${action} · ${d} m`, 'kin holding', a.gripT);
        } else add(a.x, 1.4, a.z, `${this.name(a)}, ${d} m`, 'kin');
      } else if (me.mimic && !blind && d < 12 && renderer.game.reach(me.x, me.z, a.x, a.z) > 0.95) add(x, 2.05, z, this.name(a));
    }
    const goal = this.#goal(target, s, me, renderer);
    if (goal) want.push(goal);
    if (!me.mimic && me.alive && !s.me.held && !s.me.laden && s.lift === LIFT_STATE.waiting && !s.me.work && !s.me.guarding) {
      // Let the listener turn towards one double-click even when the
      // transmitter is round a bend. The other calls stay on the map.
      const pulse = s.calls.find((p) => callAge(s, p) < 1.45 && Math.hypot(me.x - p.x, me.z - p.z) > 3);
      if (pulse) {
        const bearing = this.#goal(pulse, s, me, renderer);
        if (bearing) {
          bearing.y = Math.max(innerHeight * 0.35, Math.min(innerHeight * 0.66, bearing.y));
          if (goal && Math.abs(bearing.x - goal.x) < 135 && Math.abs(bearing.y - goal.y) < 44) bearing.y += 46;
          want.push(bearing);
        }
      }
    }
    const box = $('#marks');
    while (this.marks.length < want.length) { const e = document.createElement('span'); e.append(document.createElementNS('http://www.w3.org/2000/svg', 'svg'), new Text()); e.firstChild.setAttribute('viewBox', '0 0 16 16'); box.append(e); this.marks.push(e); }
    this.marks.forEach((e, i) => {
      const w = want[i];
      e.hidden = !w;
      if (!w) return;
      e.style.left = `${w.x}px`; e.style.top = `${w.y}px`;
      if (e.textContent !== w.text) e.lastChild.data = w.text;
      if (e.badge !== w.badge) {
        e.badge = w.badge;
        e.firstChild.style.cssText = w.badge ? `color: ${w.badge.ink}` : 'display: none';
        e.firstChild.innerHTML = w.badge ? markup(w.badge.icon) : '';
      }
      if (e.className !== w.kind) e.className = w.kind;
      if (w.progress !== undefined) e.style.setProperty('--grip', w.progress);
    });
  }

  /** What lies which way. They clear off for anything that needs your eyes or both your hands. */
  #waymarks(dt, s, me, renderer, target) {
    const m = s.me;
    if (me.mimic || !me.alive || s.outcome || this.mapOn || m.held || m.work || m.guarding || m.contest || s.lift === LIFT_STATE.open) return this.ways.draw();
    const reading = m.focus === FOCUS.station;
    const marks = waymarks(s, this.scenery, me).filter(({ at }) => at !== target && !(m.focus === FOCUS.station && this.scenery.stations[m.focusId] === at));
    this.ways.draw(arrange(marks, innerWidth, innerHeight, ({ x, y, z, d }) => {
      // Settle onto a thing as it comes into view, and lift off it again behind rock.
      const now = d < 14 && renderer.game.reach(me.x, me.z, x, z) > 0.95 ? 1 : 0, key = `${x},${z}`, was = this.sight.get(key) ?? now;
      const seen = was + Math.max(-4 * dt, Math.min(4 * dt, now - was));
      this.sight.set(key, seen);
      return { p: renderer.project(x, y, z), seen, left: (x - me.x) * Math.cos(me.yaw) - (z - me.z) * Math.sin(me.yaw) < 0 };
    }), reading);
  }

  /** The mark for the task in hand. */
  #goal(target, s, me, renderer) {
    if (!target || s.outcome || this.mapOn) return null;
    if (s.me.focus === FOCUS.station && this.scenery.stations[s.me.focusId] === target) return null;
    const dx = target.x - me.x, dz = target.z - me.z;
    const d = Math.hypot(dx, dz);
    if (target === this.gate && d < (s.lift === LIFT_STATE.called ? 6 : 2)) return null;
    let label, style = '';
    if (target === this.gate) label = 'Lift gate';
    else if (target === this.refill) label = `Resupply · ${sprays(s.stock)} ·`;
    else if (target === this.press) label = 'Kit bench';
    else if (target.kit === true) label = 'Repair kit';
    else if (target.slot !== undefined) label = this.name(target);
    else if (target === this.box) label = 'Call box';
    else if (target === this.cart) label = 'Ore cart';
    else if (this.banks.includes(target)) label = 'Lift sockets';
    else if (target === this.wall || target === this.bench) {
      if (d < 3.2) return null;
      label = target === this.wall ? 'Tool wall' : 'Repair bench';
    } else if (target.what === STATION.valve) {
      const { leaking, burst } = s.regions[target.sector];
      label = leaking ? 'Leak · Valve' : burst ? 'Mend the pipe' : 'Spray tap';
      if (burst) style = ' fault';
    } else if (target.what === STATION.machine) {
      const { name } = MACHINES[target.sector], { broken } = s.regions[target.sector];
      label = broken ? `Mend the ${name.toLowerCase()}` : name;
      if (broken) style = ' fault';
    } else {
      label = 'Amber call';
      style = ' call';
    }
    const p = renderer.project(target.x, target.y ? target.y + 0.4 : 2.3, target.z);
    const text = `${label}  ${Math.ceil(d)} m`;
    const edge = Math.min(86, innerWidth * 0.25);
    if (!p || p.x < edge || p.x > innerWidth - edge) {
      const left = p ? p.x < edge : dx * Math.cos(me.yaw) - dz * Math.sin(me.yaw) < 0;
      return { x: left ? edge : innerWidth - edge, y: innerHeight * 0.48, text, kind: (left ? 'goal left' : 'goal right') + style };
    }
    return { x: p.x, y: Math.max(innerHeight * 0.27, Math.min(innerHeight * 0.72, p.y - 26)), text, kind: 'goal pin' + style };
  }
}

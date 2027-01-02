// What the player reads: needs, prompts, warnings, the scanner's trace and the map.
import { drawBreath, drawTrace } from './trace.js';
import { INK } from './palette.js';
import { AWAKE, FOCUS, GAS, GRIP, HELD, JOB, KINDS, KIT, KIT_RACK, LIFT, LIFT_STATE, LOOT, ORE_CAP, SEAR, STATION, STRAINS, TOOL, changingShape, propAt, yields } from './core.js';
import { actorName } from './cast.js';
import { gesture, showGesture } from './gestures.js';
import { disguise, fixturePicture, picture, pips, propPicture, routeArt, searchForCell, tapPicture } from './illustrations.js';
import { fateLine } from './honours.js';
import { dispatchLine, radioCue, unfound, welcome } from './dispatch.js';
import { MACHINES, SECTORS, banks, lastLegs, list, sectorAt } from './regions.js';
import { ease } from './session.js';
import { aboard } from './stage.js';
import { Dashboard } from './dashboard.js';
import { drawMap } from './map.js';
import { Mechanism } from './mechanism.js';
import { describe, facts } from './card.js';
import { markup, svg } from './glyphs.js';
import { FOOT, TOP, Waymarks, arrange, hang, toolWork, waymarks } from './waymarks.js';
import { FIND } from './gfx/find.js';
import { cause, stoppage } from './spray-line.js';
import { urge } from './struggle.js';
import { NEEDS, PIPE_REPAIR_GEAR, REPAIR_GEAR, bayPrompt, benchAction, benchTool, condition, fault, foundTool, gear, haul, oreRoom, peg, sweepLabel, soundTool } from './workshop.js';

const CRADLE = KINDS.findIndex((k) => k.name === 'cell cradle');
const $ = (s) => document.querySelector(s);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const holding = (a) => a.grip === GRIP.snare || a.grip === GRIP.grapple;
const sprays = (n) => `${n} spray${n === 1 ? '' : 's'}`;
const shelf = (n) => (n ? `The tank holds ${sprays(n)}` : 'The tank is dry');
const away = (p, me) => Math.hypot(p.x - me.x, p.z - me.z);
/** What is in this miner's arms, in a word. */
/** It grows down the plate as the tool on it wears. */
const CRACK = '<svg class="crack" viewBox="0 0 56 56" aria-hidden="true"><path pathLength="1" d="M35 0 30 11 37 19 25 29 31 38 20 46 23 56"/></svg>';
const cargo = (m) => (m.parts ? 'kit' : m.core ? 'cell' : 'richium');
/** Light on a hunter, from 0 to 1, that is enough to mention. Past `SEAR` it is enough to shout about. */
const DIM = 0.25;
const showsSearch = route => route?.[1] === 'E + mouse' && route[2] === 'cell';
const aimedRoot = s => s.clouds.find(c => c.drilling) ?? s.clouds.find(c => c.sighted);
const provision = e => e.b
  ? `${svg('fuel')} +${Math.ceil(e.b)}<span class="spoken"> fuel</span>`
  : `+ ${picture('flare')}${gesture('G')}<span class="spoken">Flare · Press G to light the way</span>`;

function servoSpeed(sweep) {
  return sweep.boostGain == null ? 'Faster movement' : `+${Math.round(sweep.boostGain * 100)}% speed`;
}

/** Whether the next tool off this hook works. Never send anybody for one that does not. */
const soundHook = (s, kit) => s.shop.rack[kit - 1] > 0 && s.shop.wear[kit - 1] < 1;

// The object turns in 3D above the caption. Point to its destination below.
function receipt(loot, me, m, before, loose) {
  if (loot === LOOT.boost) {
    const refill = (before?.sweep ?? m.sweep.charge) < m.sweep.capacity ? '+1 sweep' : 'Scanner full';
    return ['Servo boost', `${servoSpeed(m.sweep)} · ${refill}`, INK.mist, []];
  }
  const kit = foundTool[loot], tool = gear[kit];
  if (tool) {
    if (before?.kit === kit) return [tool.name, 'Spare at your feet', tool.ink, [tool.icon, 'drop']];
    if (me.kit === kit) return [tool.name, 'On your suit', tool.ink, [tool.icon, 'miner']];
    return [tool.name, 'It’s at your feet', tool.ink, m.laden ? [tool.icon, 'drop'] : [tool.icon, 'E', 'miner']];
  }
  if (loot === LOOT.core) return loose ? ['Power cell', 'At your feet', INK.cell, ['cell', 'drop']]
    : ['Power cell', 'Behind the lift', INK.cell, ['cell', 'socket']];
  if (loot === LOOT.collar) return ['Pipe collar', 'In the crew’s store · Fit it at any sound valve', INK.mist, ['collar', 'valve']];
  return !before || before.charges < m.fullCharges
    ? ['Can of spray', 'Can full', INK.mist, ['spray', 'clear']]
    : ['Can of spray', 'You were full · Sent to the tank', INK.mist, ['spray', 'refill']];
}

// If only the lid differs, F already does that job. Offering E here would
// invite a second copy the instant a hunter shuts a freshly copied lid.
const sameFinish = (me, prop) => !me.native && me.kind === prop.kind && me.tint === prop.tint;

function shellKeys(shell, used, folded) {
  const action = (key, to, hint) => `<span class="route" title="${hint}">
    <span class="spoken">${key} to ${hint}</span><span aria-hidden="true">${routeArt([key, to])}</span></span>`;
  const pose = folded ? action('Space', shell.walking, 'get up') : action('Space', used ? shell.foldedOpen : shell.folded, 'hide');
  const lid = used ? action('F', shell.prop, 'shut your lid') : action('F', shell.open, 'open your lid');
  return `<span class="choices">${pose}${lid}</span>`;
}

function order(s, hive) {
  if (hive) return routeArt(['mimic', 'back', 'grip', 'emptyLift']);
  const load = (count, from, to) => `<span class="load ${from}">×${count} ${routeArt([from, to])}</span>`;
  return load(s.coresNeeded - s.cores, 'cell', 'socket') + '<b>+</b>' + load(s.quota, 'heap', 'cart')
    + '<b>→</b>' + routeArt(['call', 'aboard']);
}

/** The line of signs under a prompt. At a place it is the second line of its card. At the tool wall it is what the tool is for. */
function wanted(more, card) {
  if (more?.scan) return `<span class="also-scan">${gesture('Hold right mouse')}${svg('scan')} Scan</span>`;
  if (!more && !card) return '';
  if (more?.spore) {
    const drill = gear[KIT.drill];
    return `<span><i class="need" style="--ink:var(--bruise)">${svg('spore')}</i><b class="spoken">Stage ${more.spore} spore</b>${pips(more.spore, 3)}</span>`
      + `<span><i class="need${more.equipped ? ' have' : ''}" style="--ink:${drill.ink}">${svg(drill.icon)}</i>${drill.name}</span>`;
  }
  if (more?.fit) return `<span class="route" aria-hidden="true">${routeArt(['collar', more.fit])}</span>` + facts(card ?? {});
  if (more?.rack) {
    return `<span class="route" aria-hidden="true">${routeArt(more.rack)}</span>
      <span aria-hidden="true">${pips(more.kits, KIT_RACK)}</span>
      <span class="spoken">${more.kits} of ${KIT_RACK} kits on the rack</span>`;
  }
  if (more?.uses) {
    const item = gear[more.uses];
    const pickup = more.from ? [more.from, item.icon] : [item.icon];
    const uses = item.uses.map(([icon]) => routeArt([icon])).join('<span>/</span>');
    return `<span class="route" aria-hidden="true">${routeArt(pickup)}<b>→</b>${uses}</span>
      <span class="spoken">For ${item.uses.map(([, name]) => name).join(', ')}</span>`;
  }
  return facts(card ?? { needs: more.needs.map((need) => ({ icon: need, ...NEEDS[need] })) }, true);
}

export class Hud {
  constructor() {
    this.root = $('#hud');
    this.mechanism = new Mechanism($('#work canvas'));
    this.text = new Map();
    this.marks = [];
    this.ways = new Waymarks($('#ways'));
    this.dash = new Dashboard($('#top'));
    this.mapOn = false;
    this.trace = { t: 9, result: null };
  }
  /** Set text only when it changes, so sixty frames a second cost nothing. */
  #say(sel, value, html = false) {
    if (this.text.get(sel) === value) return;
    this.text.set(sel, value);
    $(sel)[html ? 'innerHTML' : 'textContent'] = value;
  }
  #route(sel, steps) {
    const panel = $(sel), key = steps?.join('/') ?? '';
    if (panel.dataset.steps === key) return;
    panel.dataset.steps = key;
    panel.innerHTML = steps ? routeArt(steps) : '';
  }
  #class(sel, name, on) { $(sel).classList.toggle(name, !!on); }
  start(scenery, names = {}) {
    this.scenery = scenery;
    this.mechanism.key = null;
    this.names = names;
    this.provision = '';
    this.tagMatched = false;
    this.findAge = 0;
    this.found = this.snapped = this.before = undefined;
    this.foundLoose = false;
    this.lampWas = this.litOnce = false;
    this.box = scenery.stations.find((st) => st.what === STATION.lift);
    this.cart = scenery.stations.find((st) => st.what === STATION.cart);
    this.banks = banks(scenery);
    this.refill = scenery.stations.find((st) => st.what === STATION.resupply);
    this.wall = scenery.stations.find((st) => st.what === STATION.harness);
    this.bench = scenery.stations.find((st) => st.what === STATION.bench);
    this.press = scenery.stations.find((st) => st.what === STATION.kitBench);
    this.valves = scenery.stations.filter((st) => st.what === STATION.valve);
    this.receptacles = scenery.stations.filter((st) => st.what === STATION.receptacle);
    this.pod = { v: 0, stage: 0, said: 0, fade: 0 };
    this.gate = { x: LIFT.x, z: LIFT.z + LIFT.half };
    this.trace = { t: 9, result: null };
    this.pulled = this.way = 0;
    this.sight = new Map();
    $('#feed').replaceChildren();
    this.radio = { lines: [], t: 0, hello: true };
    this.flow = null;
    $('#dispatch').classList.remove('on');
    this.root.hidden = false;
  }
  stop() { this.root.hidden = true; }

  /** A paused shift may have no next frame to hide the plan. */
  closeMap() {
    this.mapOn = false;
    this.#class('#map', 'on', false);
  }

  seek(view, history) {
    this.pulled = this.way = 0;
    this.trace = { t: 9, result: null };
    this.provision = '';
    this.tagMatched = false;
    this.found = this.snapped = this.before = undefined;
    this.foundLoose = false;
    this.findAge = 0;
    for (const { event, age, sweepBefore } of history) {
      this.#readScan(event, view.snap.slot, age);
      if (age >= FIND.seconds) continue;
      // Loot belongs to this viewer. Its first field is the find, not a slot.
      if (event.what === 'loot') this.tagMatched = false;
      if (event.what === 'loot' && event.a === LOOT.boost) {
        this.found = LOOT.boost;
        this.before = { sweep: sweepBefore };
        this.findAge = age;
      }
      if (event.a !== view.snap.slot) continue;
      if (event.what === 'tagMatched') this.tagMatched = !event.b;
      if (event.what === 'salvaged') {
        this.found = event.b;
        this.findAge = age;
      }
      if (event.what === 'provisioned') this.provision = provision(event);
      if (event.what === 'coreDropped') this.foundLoose = true;
    }
  }
  #readScan(e, self, t) {
    if (e.what === 'scanClear') this.trace = { t, result: 'clear', shiver: e.b === 1 };
    if (e.a !== self) return;
    if (e.what === 'scanStart') this.trace = { t, result: null };
    if (e.what === 'scanMimic') this.trace = { t, result: 'mimic' };
  }
  /** Hive names go by seat, so a hunter out of sight still has one. */
  absent(slot, actors) { return { slot, mimic: true, name: slot - [...actors.values()].filter((a) => !a.mimic).length }; }
  name(a) { return a ? this.names[a.slot] ?? actorName(a) : 'Someone'; }
  /** The sign and name fit beside the gauges. Keep the full account for speech. */
  feed(message, tone, label, ...steps) {
    const list = $('#feed');
    const duplicate = [...list.children].find(item => item.getAttribute('aria-label') === message);
    const li = document.createElement('li');
    li.className = tone;
    li.setAttribute('aria-label', message);
    li.innerHTML = `<span aria-hidden="true"></span><span class="route" aria-hidden="true">${routeArt(steps)}</span>`;
    li.firstChild.textContent = label;
    if (duplicate) {
      li.dataset.count = Number(duplicate.dataset.count ?? 1) + 1;
      li.firstChild.append(' ×' + li.dataset.count);
      duplicate.remove();
    }
    li.addEventListener('animationend', () => li.remove());
    list.append(li);
    while (list.children.length > 3) list.firstChild.remove();
    return li;
  }

  #cancel(topic) {
    const r = this.radio;
    if (r.current?.topic === topic) r.t = 0;
    r.lines = r.lines.filter(item => item.topic !== topic);
  }

  react(e, view) {
    const { snap, actors } = view, self = snap.slot, hive = actors.get(self)?.mimic;
    const who = this.name(actors.get(e.a)), you = e.a === self;
    const subject = you ? 'You' : who;
    const relief = hive ? 'bad' : 'good', trouble = hive ? 'good' : 'bad';
    const { stations } = this.scenery;
    const line = dispatchLine(e, { ...view, stations }, slot => this.name(actors.get(slot)));
    if (line) {
      const [topic, route] = radioCue(e, snap, this.scenery, hive);
      const r = this.radio;
      if (e.what === 'gridLost') {
        r.lines.length = 0;
        r.t = 0;
      }
      if (topic === 'line' || topic === 'pump') this.flow?.remove();
      this.#cancel(topic);
      r.lines.push({ topic, route, line });
    }
    switch (e.what) {
      case 'coreDropped': if (you) this.foundLoose = true; break;
      case 'coreTaken':
        this.feed(you ? 'You have a power cell' : `${who} is carrying a power cell`, 'cell', subject, 'cell');
        break;
      case 'made':
        if (!hive) {
          if (e.b === 1) this.feed('The press sent richium to the cart', 'good', '+1', 'press', 'cart');
          else this.feed('The kit maker hung up a repair kit', 'good', '+1', 'maker', 'kit');
        }
        break;
      case 'oreBanked':
        this.feed(`${subject} loaded ${e.b} richium`, relief, `${subject} +${e.b}`, 'heap', 'cart');
        break;
      case 'dazzled':
        if (e.b === self) this.feed('Light broke your pounce', 'bad', 'Dazzled', 'lamp', 'shade');
        else if (you) this.feed('Light stopped the pounce', 'good', 'Safe', 'lamp', 'freed');
        break;
      case 'wallPin':
        if (you) this.feed('Pinned against the wall', 'bad', 'Pinned', 'mimic', 'grip');
        break;
      case 'grapple':
        if (!you) {
          const hunter = hive && this.name(actors.get(e.b % 100));
          this.feed(hive ? `${hunter} has ${who}` : `${who} is caught. Help them`, trouble, hive ? `${hunter} · ${who}` : who, 'grip');
        }
        break;
      case 'eaten':
        if (hive || !line) this.feed(`${subject} eaten`, trouble, subject, 'lost');
        break;
      case 'freed':
        if (e.a !== e.b) {
          const helper = e.b === self ? 'You' : this.name(actors.get(e.b));
          this.feed(`${helper} freed ${you ? 'you' : who}`, relief, `${helper} · ${subject}`, 'freed');
        } else if (you && !snap.me.breakaway) this.feed('You slipped free', 'good', subject, 'freed');
        break;
      case 'scanMimic': case 'scanClear': case 'scanStart':
        this.#readScan(e, self, 0);
        if (e.what === 'scanMimic' && !you) {
          const found = e.b === self ? 'A scan found you' : 'A scan found one of us';
          this.feed(hive ? found : `${who} scanned a mimic`, 'bad', hive ? e.b === self ? 'You' : 'Spotted' : who, 'scan', 'mimic');
        }
        break;
      case 'blackout': this.feed(`${SECTORS[e.a]} is dark. Its cell is out`, trouble, SECTORS[e.a], 'lampOff'); break;
      case 'sabotage':
        if (!line) this.feed(`${this.#fixture(e.a)} broken`, trouble, SECTORS[stations[e.a].sector], fixturePicture(stations[e.a], this.scenery), 'broken');
        break;
      case 'repaired':
        if (!line) {
          const station = stations[e.b], sign = fixturePicture(station, this.scenery);
          this.#cancel(station.what === STATION.valve ? 'line' : sign);
          this.feed(`${subject} mended ${this.#name(stations[e.b])}`, relief, subject, sign, 'clear');
        }
        if (!hive) this.#flowing(snap, e.b);
        break;
      case 'provisioned':
        this.provision = provision(e);
        break;
      case 'tagMatched':
        if (e.b) this.feed('The lid that caught you answered your sweep', 'bad', 'False tag', 'scan', 'grip');
        else this.tagMatched = true;
        break;
      case 'loot':
        this.tagMatched = false;
        if (e.a === LOOT.boost) this.found = LOOT.boost;
        break;
      case 'salvaged': {
        if (you && e.b !== LOOT.empty) this.found = e.b;
        if (e.b === LOOT.empty || e.b === LOOT.core || you) break;
        if (e.b === LOOT.can) {
          if (!hive) this.feed(`${who} found a full can of spray`, 'good', who, 'box', 'spray');
        } else if (e.b === LOOT.collar) {
          this.feed(`${who} found a pipe collar`, relief, who, 'box', 'collar');
        } else {
          const item = gear[foundTool[e.b]];
          this.feed(`${who} found a ${item.name.toLowerCase()}`, relief, who, 'box', item.icon);
        }
        break;
      }
      case 'collared': this.feed(`${subject} protected the ${SECTORS[e.b]} line`, relief, SECTORS[e.b], 'collar', tapPicture(this.scenery, e.b)); break;
      case 'kitMade': if (!hive) this.feed(`${subject} made a repair kit`, 'good', subject, 'kitBench', 'kit'); break;
      case 'kitReturned': if (!hive) this.feed(`${subject} put a repair kit back`, 'good', subject, 'kit', 'kitBench'); break;
      case 'kitTaken': if (you) this.feed('You have a repair kit. Drawing spray drops it', 'good', subject, 'kit'); break;
      case 'toolDropped': if (!hive) this.feed(`${subject} put down the ${gear[e.b].name.toLowerCase()}`, '', subject, gear[e.b].icon, 'drop'); break;
      case 'kitDropped': if (you) this.feed('You put the repair kit down', '', subject, 'kit', 'drop'); break;
      case 'oreTaken': if (!hive) this.feed(`${subject} carrying ${e.b} richium`, you ? 'good' : '', `${subject} · ${e.b}`, 'heap'); break;
      case 'oreDropped': if (!hive) this.feed(`${subject} put down ${e.b} richium`, '', `${subject} · ${e.b}`, 'heap', 'drop'); break;
      case 'rebuilt':
        if (!hive) this.feed(`${subject} mended the ${gear[e.b].short.toLowerCase()}`, 'good', subject, gear[e.b].icon, 'clear');
        break;
      case 'equipped':
        if (you && e.b && snap.me.wear >= 1) this.feed(`${gear[e.b].short} ${condition(e.b, 1).toLowerCase()}. Take it to the repair bench`, 'bad', condition(e.b, 1), gear[e.b].icon, 'bench');
        else if (you && e.b) this.feed(`${gear[e.b].name} · ${gear[e.b].perk}`, 'good', gear[e.b].short, gear[e.b].icon);
        else if (you) this.feed('Tool returned', 'good', 'Returned', 'hook');
        break;
      case 'cutOff':
        if (!line && snap.grid) this.feed(`${subject} cut off the short in ${SECTORS[e.b]}`, relief, SECTORS[e.b], 'short', 'clear');
        break;
      case 'rupture':
        if (!line) this.feed(`Spray pipe burst in ${SECTORS[e.a]}`, trouble, SECTORS[e.a], tapPicture(this.scenery, e.a), 'broken');
        break;
      case 'sealed':
        if (!line) this.feed(`${subject} shut the valve in ${SECTORS[e.b]}`, relief, SECTORS[e.b], tapPicture(this.scenery, e.b), 'clear');
        break;
      case 'kitLost':
        if (you) this.snapped = e.b;
        if (!hive && !line) this.feed(`${subject} · ${gear[e.b].short} ${condition(e.b, 1).toLowerCase()} · Repair bench`, 'bad', subject, gear[e.b].icon, 'bench');
        break;
      case 'sporeHit':
        if (you && !(e.b && snap.me.job === JOB.uproot)) {
          if (e.b) this.feed(`Root still alive · ${sprays(e.b)} to kill it`, '', `×${e.b}`, 'spray', 'spore');
          else this.feed('Root destroyed · Gas clearing', 'good', 'Clearing', 'spore', 'clear');
        }
        break;
      case 'relight': this.feed(`Cell returned in ${SECTORS[e.a]}`, relief, SECTORS[e.a], 'cell', snap.grid ? 'lamp' : 'socket'); break;
      case 'rally': if (!hive && !you) this.feed(`${who} is calling you over`, '', who, 'rally'); break;
      case 'misted':
        if (you) this.feed('Caught in the mist', 'bad', 'Mist', 'spray', 'mimic');
        else if (e.b === self) this.feed('Your cloud caught a hunter', 'good', 'Hit', 'spray', 'mimic');
        break;
      case 'bluffed': this.feed('They believed it', 'good', 'Fooled them', 'trusted'); break;
      case 'hatched': this.feed('Another one hatches', '', '+1', 'mimic'); break;
      case 'resupplied':
        if (you && away(e, this.refill) > 2) this.feed('One spray from the line', 'good', '+1', 'spray');
        else if (you && e.b) this.feed(`Fuel full, and ${sprays(e.b)}. ${shelf(snap.stock)}`, 'good', `+${e.b}`, 'spray');
        else if (you) this.feed('Fuel full', 'good', 'Full', 'fuel');
        break;
    }
  }

  /** One line at a time, long enough to read. If they pile up, the older ones no longer matter. */
  #dispatch(dt, view, task) {
    const r = this.radio;
    r.t -= dt;
    if (r.hello) {
      r.hello = false;
      if (view.snap.time < 5) {
        r.lines.push({ line: welcome(view), first: true });
        const follow = unfound(view);
        if (follow) r.lines.push({ line: follow, route: searchForCell(), topic: 'order' });
      }
    }
    // A lid and the hand motion in the job corner already give the search order.
    if (showsSearch(task)) {
      if (showsSearch(r.current?.route)) r.t = 0;
      if (r.lines.length) r.lines = r.lines.filter(call => !showsSearch(call.route));
    }
    if (r.lines.length > 2) r.lines.splice(0, r.lines.length - 2);
    // Nobody listens to the radio with something wrapped round them. The news waits.
    const held = view.snap.me.held || view.snap.me.scanned || view.snap.me.latch >= 0 || view.snap.me.grip !== GRIP.open;
    if (!held && r.lines.length && r.t < (r.lines.length > 1 ? 1.6 : 0.4)) {
      r.current = r.lines.shift();
      const hive = view.actors.get(view.snap.slot).mimic, { line, first, route } = r.current;
      const panel = $('#dispatch');
      panel.classList.toggle('order', !!first);
      if (first) {
        panel.innerHTML = `<span class="route" aria-hidden="true">${order(view.snap, hive)}</span><span class="spoken"></span>`;
        panel.lastElementChild.textContent = line;
        panel.append(hive ? 'Leave the cage empty' : 'One free miner wins');
      } else {
        panel.innerHTML = `<span class="route" aria-hidden="true">${routeArt(route)}</span>`;
        panel.append(line);
      }
      r.t = 2.4 + line.length * 0.045;
      view.events.push({ what: hive ? 'murmur' : 'radio', a: -1, b: 0, x: 0, z: 0 });
    }
    this.#class('#dispatch', 'on', r.t > 0 && !held);
  }

  /** The next action, its explanation and an optional destination. */
  #task(s, me, rescue) {
    if (me.mimic) {
      if (s.me.grip !== GRIP.open || s.me.scanned || s.me.latch >= 0) return ['', ''];
      if (s.me.job === JOB.spring) return ['Springing', 'They can still turn.', null, ['back', 'grip']];
      if (s.me.reeling) return ['Driven back', s.me.inMist ? 'Strafe out of the mist.' : 'Turn or strafe into shade.', null, ['A or D', 'shade']];
      if (s.me.seized) return ['Stunned', 'Get out of sight.', null, ['shade', 'Wait']];
      if (s.me.prey >= 0 && s.me.set < 1 && s.me.cooldown <= 0) return ['Their back is open', 'Grab before they turn.', null, ['back', 'Left mouse', 'grip']];
      if (s.me.set >= 1 && s.me.prey >= 0) return ['Their back is open', 'Spring before they turn.', null, ['back', 'Left mouse', 'grip']];
      if (s.me.pounce === 'pin') return ['Against the wall', 'Pounce before they step clear.', null, ['Left mouse', 'grip']];
      if (s.me.pounce === 'dazzle') return ['Too much light', 'A pounce will knock you back.', null, ['lamp', 'shade']];
      if (s.me.pounce === 'shove') return ['Drive them back', 'Line them up with rock.', null, ['Left mouse', 'miner']];
      if (s.me.set < 1 && s.me.guarded && s.me.prey < 0) {
        if (s.me.cooldown > 0 && (this.scenery.awake & AWAKE.wallPin)) return ['Recovering', 'Keep out of the beam.', null, ['Wait', 'shade']];
        return ['They’re facing you', 'Circle behind them.', null, ['miner', 'A or D', 'back']];
      }
      if (s.me.job === JOB.shed) return ['Shedding', 'Run faster in the dark.', null, ['Wait', 'mimic', 'shade']];
      if (s.me.job === JOB.morph) {
        const next = disguise(me.morph?.kind);
        return ['Growing a shell', 'Wait for the click.', null, ['mimic', 'Wait', next?.walking ?? 'shell']];
      }
      if (s.me.noRoom) return ['Make room', 'Step clear or turn.', null, ['A or D', 'Space']];
      if (me.exposure > SEAR && !s.me.setting) return ['Light burns', 'Retreat into shade.', null, ['lamp', 'run', 'shade']];
      if (s.me.setting && s.me.tag > 0) return ['They can see you', 'Grab or get away.', null, ['eye', 'Space', 'run']];
      if (s.me.set >= 1 && s.me.ringing > 0) return ['False footsteps', 'Trust the grab cue.', null, ['walk', 'barred']];
      if (s.actors.some((a) => a.mimic && holding(a) && Math.hypot(a.x - me.x, a.z - me.z) < 12)) {
        return ['Cover the catch', 'Flank the rescuer.', null, ['walker', 'back', 'grip']];
      }
      if (s.lift !== LIFT_STATE.waiting) return ['Stop every rider', s.grid ? 'Catch a straggler.' : 'Strike in the dark.', null, ['grip', 'emptyLift']];
      if (!s.grid) return ['Hunt in darkness', 'Avoid their lamps.', null, ['shade', 'grip']];
      if (s.sonarPrints?.length && !s.me.calling) {
        const count = s.sonarPrints.length;
        return [count === 1 ? '1 sonar echo' : `${count} sonar echoes`, 'Turn to see where they were.', null, ['sonar', 'eye']];
      }
      if (s.me.site && !s.clouds.some(c => c.own && c.stage)) return ['Plant a spore', 'Aim low near a machine.', null, ['target', 'G', 'spore']];
      const shell = disguise(me.kind);
      if (s.landingIn && s.me.set >= 1) return ['In position', 'Listen for the lift.', null, [shell.folded, 'Wait', 'emptyLift']];
      if (s.me.lure && s.me.canSignal) {
        if (!s.me.calling) return ['Lure a miner', 'Imitate a lost gear tag.', null, [shell.folded, 'E', 'scan']];
        if (s.me.lure.focus < 1) return ['Concentrating', 'Stay folded. Sonar breaks the signal.', null, [shell.folded, 'Wait', 'scan']];
        if (s.me.lure.heard > 0) return ['A miner picked it up', 'Listen for footsteps.', null, ['scan', 'walk', 'grip']];
        return ['Gear tag armed', 'Wait for a sweep.', null, [shell.calling, 'Wait', 'scan']];
      }
      if (s.me.job === JOB.sabotage || s.me.offer === JOB.sabotage) {
        return this.scenery.stations[s.me.focusId]?.what === STATION.strings
          ? ['Cut the lights', 'Darken the diggings.', null, ['strings', 'Hold E', 'lampOff']]
          : ['Tear it open', 'Ambush the repair.', null, [fixturePicture(this.scenery.stations[s.me.focusId], this.scenery), 'Hold E', 'broken']];
      }
      const prop = this.#prop(s, s.me.focusId);
      if (s.me.offer === JOB.morph && !sameFinish(me, prop)) {
        const next = disguise(prop.kind);
        const model = prop.used ? next.open : next.prop;
        return [me.native ? 'Copy a prop' : 'Change shape', 'Faster in shadow.', null, [model, 'E', next.walking]];
      }
      if (s.me.focus === FOCUS.prop && prop?.kind === CRADLE) {
        return ['Fixed to the floor', 'Find a loose object.', null, ['socket', 'barred']];
      }
      if (me.native) return ['Copy a prop', 'Look at a loose object.', null, ['target', 'E', 'shell']];
      if (me.used && shell.open) return ['Shut your lid', 'Give them a reason to open it.', null, [shell.open, 'F', shell.prop]];
      const down = this.#down(s).filter((st) => st.what !== STATION.valve && (st.what !== STATION.machine || st.sector === 5)).sort((a, b) => away(a, me) - away(b, me))[0];
      if (down && !s.me.setting) return [`Ambush the repair in ${SECTORS[down.sector]}`, 'Hide beside it. Watch for the wrench.', null, [shell.walking, 'Space', shell.folded]];
      if (s.me.setting) {
        return KINDS[me.kind].opens
          ? ['Listen for footsteps', 'Wait for the last pull.', null, [shell.folded, 'Wait', 'grip']]
          : ['Listen for footsteps', 'They hear the pulse too.', null, ['Right mouse', 'sonar']];
      }
      return ['Fold into cover', s.me.blend < 0.4 ? 'Stand beside others like you.' : 'Wait for busy hands.', null, [shell.walking, 'Space', shell.folded]];
    }
    const m = s.me;
    if (m.lamp) this.litOnce = true;
    if (m.held || m.againstWall || m.breakaway > 0) return ['', ''];
    if (m.job === JOB.pull) return ['Pull!', 'Follow the swing.', null, ['hand', 'A or D', 'freed']];
    if (m.offer === JOB.pull && !m.charges) return ['Pull them free', 'Pull with the swing.', null, ['grip', 'E', 'hand']];
    // At departure a rescue in hand takes priority. A distant call for help
    // must still leave the way to the gate on screen.
    const nearby = m.offer === JOB.pull || s.lift === LIFT_STATE.waiting && !s.canCall;
    const caught = rescue || nearby && s.actors.find(a => a.held === HELD.grappled && Math.hypot(me.x - a.x, me.z - a.z) < 10);
    if (caught) {
      const ready = me.tool === TOOL.spray, help = `Free ${this.name(caught)}`;
      if (m.job === JOB.draw) return [help, 'Aim at the hunter.', null, ['spray', 'Hold left mouse', 'freed']];
      if (m.charges) return [help, 'Spray the hunter.', null, ready ? ['spray', 'Left mouse', 'freed'] : ['R', 'spray', 'freed']];
      if (m.laden && caught.held === HELD.grappled) return [help, 'Put the load down to pull.', null, ['Q', 'drop', 'hand']];
      return [help, 'Get close. Light slows the grip.', null, m.lamp ? ['lamp', 'grip'] : ['F', 'lamp', 'grip']];
    }
    if (s.lift === LIFT_STATE.open) {
      if (aboard(me)) return ['You’re aboard', 'Cover the gate.', null, ['spray', 'freed']];
      return ['Get in the lift', 'One free miner wins.', this.gate, ['walker', 'W', 'aboard']];
    }
    if (s.lift === LIFT_STATE.called) return ['Hold the gate', !s.grid ? 'Keep a lamp on them.' : 'Keep spray ready.', this.gate, [s.grid ? 'spray' : 'lamp', 'lift']];
    if (s.canCall) return ['Call the lift', s.grid ? 'Refill first. Cover the gate.' : 'Steady the needle on green.', this.box, ['call', 'E + mouse', 'lift']];
    if (m.core) return this.#deliver(s, me);
    const leak = this.valves.find((st) => s.regions[st.sector].leaking && away(st, me) < 14);
    if (m.parts && !leak) return this.#fit(s, me);
    const nearShaft = Math.hypot(me.x - LIFT.x, me.z - LIFT.z) < 13;
    const hung = (kit) => soundHook(s, kit);
    if (m.ore) return ['Load the ore cart', m.harnessed ? 'Running wears the straps.' : 'Drawing spray drops the load.', this.cart, ['heap', 'Hold E', 'cart']];
    if (!this.litOnce && m.light < 0.2 && m.fuel > 0) return ['Headlamp', 'Switch off in light to save fuel.', null, ['F', 'lamp']];
    if (me.broken && !s.shop.vise.broken) return [benchAction(me.kit, m.wear), 'Use the repair bench.', this.bench, [gear[me.kit].icon, 'bench']];
    if (leak) return ['Shut the valve', m.parts ? 'Keep the kit for the repair.' : 'Save the spray.', leak, [fixturePicture(leak, this.scenery), 'E + mouse', 'clear']];
    // Close by it is yours to deal with. Once the grid is badly shaken it is everybody's.
    const short = this.receptacles.filter((st) => s.regions[st.sector].shorting && (away(st, me) < 26 || s.grid < 0.65)).sort((a, b) => away(a, me) - away(b, me))[0];
    if (short) return [`Cut off the short in ${SECTORS[short.sector]}`, 'Save the lamps. Anyone can do it.', short, ['power', 'E + mouse', 'clear']];
    if (m.charges === 0) {
      const tap = this.valves.filter((st) => st.sector && s.regions[st.sector].tap >= 1 && !s.regions[st.sector].burst).sort((a, b) => away(a, me) - away(b, me))[0];
      if (tap && (!s.stock || away(tap, me) < away(this.refill, me))) return ['You’re out of spray', `Refill in ${SECTORS[tap.sector]}.`, tap, [fixturePicture(tap, this.scenery), 'E + mouse', 'spray']];
      if (s.stock) return ['You’re out of spray', `Cabinet · ${sprays(s.stock)}.`, this.refill, ['refill', 'E + mouse', 'spray']];
      const stop = stoppage(s, this.scenery), at = stop && this.scenery.stations.find((st) => st.what === stop.what && st.sector === stop.sector);
      return ['No spray left', stop ? cause(stop) : 'The line is filling.', at,
        stop ? ['dry', fault(stop, s).needs, fixturePicture(stop, this.scenery)] : ['pump', 'Wait', 'spray']];
    }
    if (m.lowFuel) return m.lamp
      ? ['Low fuel', 'Switch off or refill.', this.refill, ['F', 'lampOff']]
      : ['Low fuel', 'Walk unlit or refill.', this.refill, ['refill', 'E + mouse', 'fuel']];
    const chore = this.#chore(s, me, nearShaft);
    if (chore) return chore;
    if (nearShaft && hung(KIT.harness) && !s.actors.some((a) => a.alive && a.harnessed) && (!me.kit || s.time > 60)) {
      return ['Take the harness', 'Carry two loads at a run.', this.wall, ['harness', ['cell', 'heap']]];
    }
    if (nearShaft && !me.kit && s.time < 18) {
      const available = [KIT.crimper, KIT.wrench, KIT.drill].find(hung);
      if (available) {
        const tool = gear[available];
        return [`Take the ${tool.short.toLowerCase()}`, tool.perk, this.wall, ['hook', 'E', tool.icon]];
      }
    }
    const left = !me.kit && s.tools.filter((t) => t.wear < 1).sort((a, b) => away(a, me) - away(b, me))[0];
    if (left && away(left, me) < 30) return [`Dropped ${gear[left.kit].name.toLowerCase()}`, gear[left.kit].perk, left, [gear[left.kit].icon, 'E', 'miner']];
    if (nearShaft && !me.kit && s.time < 60 && !s.shop.rack[KIT.drill - 1] && !s.shop.rack[KIT.harness - 1] && s.shop.hidden[KIT.drill] && s.shop.hidden[KIT.harness]) {
      return ['Two empty hooks', 'Search the diggings.', this.wall, ['case', ['drill', 'harness']]];
    }
    if (nearShaft && hung(KIT.drill) && s.ore < s.quota && soundTool(me) !== KIT.drill) {
      return ['Take the rock drill', 'Cut the whole seam. Keep watch.', this.wall, ['hook', 'E', 'drill']];
    }
    const lacking = s.ore < s.quota, heap = lacking && s.heaps.toSorted((a, b) => away(a, me) - away(b, me))[0];
    const seam = lacking && this.scenery.veins.find((v, i) => yields(s.veins[i], soundTool(me) === KIT.drill) > 0 && away(v, me) < 3);
    if (seam && (!heap || away(heap, me) > 3 || heap.lumps < ORE_CAP)) {
      return ['Cut the richium', `${ORE_CAP} make a full load.`, null, ['seam', soundTool(me) === KIT.drill ? 'Hold E' : 'E + mouse', 'heap']];
    }
    if (heap && away(heap, me) < 9) return ['Pick up the richium', m.harnessed ? 'Carry it hands-free.' : 'Get cover for the walk back.', heap, ['heap', 'E', 'cart']];
    if (s.cores < s.coresNeeded && !(soundTool(me) === KIT.drill && lacking)) return s.toFind ? this.#find(s) : this.#region(s, me);
    if (heap) return ['Fetch the richium', 'Check the floor.', heap, ['heap', 'E', 'cart']];
    return ['Mine richium', 'Find gold in the side tunnels.', null, ['seam', 'cart']];
  }

  /** A station by its place in the scenery, in words: "The press in Processing", "The kit bench". */
  #fixture(id) {
    const st = this.scenery.stations[id];
    return st.what === STATION.bench ? 'The repair bench' : st.what === STATION.kitBench ? 'The kit bench'
      : st.what === STATION.receptacle ? `The cradle in ${SECTORS[st.sector]}` : st.what === STATION.valve ? `The line in ${SECTORS[st.sector]}` : st.what === STATION.strings ? `The light board in ${SECTORS[st.sector]}` : `The ${MACHINES[st.sector].name.toLowerCase()} in ${SECTORS[st.sector]}`;
  }

  /** What came out of the box, turning over in the middle of the screen, with what it is and where it went. */
  #unveil(s, me, renderer, working) {
    const loot = this.found, snapped = this.snapped, m = s.me, box = $('#found');
    this.found = this.snapped = undefined;
    // What they had before it, since the box may have filled them up or dressed them.
    if (loot || snapped) {
      const item = gear[snapped];
      const [name, note, ink, steps] = item ? [`${item.name} ${condition(snapped, 1).toLowerCase()}`, 'Mend it at the repair bench', '#ff8a5c', [item.icon, 'bench', 'clear']]
        : receipt(loot, me, m, this.before, this.foundLoose);
      box.classList.toggle('snapped', !!item);
      box.classList.toggle('bonus', loot === LOOT.boost);
      this.#say('#found b', name);
      this.#say('#found > span', this.tagMatched ? `Tag matched · ${note}` : note);
      this.#say('#found .route', routeArt(steps), true);
      this.#say('#found em', this.provision, true);
      this.provision = '';
      box.style.setProperty('--ink', ink);
      renderer.find.show(loot, ink, snapped);
      renderer.find.age = this.findAge;
      this.findAge = 0;
      // Start it again if one follows another.
      box.classList.remove('on'); void box.offsetWidth; box.classList.add('on');
    }
    if (m.held || m.contest || working || !me.alive || s.outcome) renderer.find.hide();
    if (!renderer.find.on) box.classList.remove('on');
    box.classList.toggle('gone', renderer.find.age > FIND.seconds - 0.25);
    this.root.classList.toggle('finding', box.classList.contains('on'));
    this.foundLoose = false;
    this.tagMatched = false;
    this.before = { kit: me.kit, charges: m.charges, sweep: m.sweep?.charge };
  }

  /** Once the pump or a pipe is mended, whether that was the last thing in the way. */
  #flowing(s, id) {
    const { what, sector } = this.scenery.stations[id];
    if (what !== STATION.valve && !(what === STATION.machine && sector === 5)) return;
    const stop = stoppage(s, this.scenery);
    this.flow?.remove();
    this.flow = stop
      ? this.feed(cause(stop), 'bad', SECTORS[stop.sector], fixturePicture(stop, this.scenery), 'broken')
      : this.feed('Spray is running to the tank', 'good', 'Flowing', 'valve', 'refill');
  }

  /** The tool on your suit, big enough to know it from the corner of your eye. */
  #worn(s, m, me, wears) {
    const item = gear[me.kit], broken = me.broken, gauge = item && (wears || me.kit === KIT.harness && m.wear > 0.01), root = soundTool(me) === KIT.drill && aimedRoot(s);
    const work = root ? { icon: 'spore', line: root.drilling ? 'Keep the bit turning' : 'Aim at the foot' }
      : item && !m.held && !m.contest && s.lift === LIFT_STATE.waiting && toolWork(s, this.scenery, me);
    const hooks = m.harnessed ? [...Array(m.cells).fill('cell'), ...Array(Math.ceil(m.ore / ORE_CAP)).fill('heap'), 'hook', 'hook'].slice(0, 2) : [];
    this.#say('#plate', svg(item?.icon ?? 'hook') + CRACK + hooks.map((what) => `<i class="${what}">${svg(what)}</i>`).join(''), true);
    this.#say('#specialist', item ? `${item.name}${gauge ? ` · ${condition(me.kit, m.wear)}` : ''}` : 'No tool');
    $('#wear').hidden = !gauge;
    $('#refit').hidden = broken || !benchTool(me.kit, m.wear) || s.shop.vise.broken;
    this.#say('#tool-use', work ? (work.icon ? svg(work.icon) : '') + work.line : '', true);
    this.#class('#worn', 'bare', !item);
    this.#class('#worn', 'torn', broken);
    this.#class('#worn', 'low', gauge && !broken && m.wear >= 0.75);
    $('#worn').style.setProperty('--ink', broken ? '#ff8a5c' : item?.ink ?? '#cfc6b1');
    $('#worn').style.setProperty('--wear', gauge ? Math.min(m.wear, 1).toFixed(3) : 0);
    if (this.wore !== me.kit) {
      this.#class('#worn', 'fresh', false);
      void $('#worn').offsetWidth;
      this.#class('#worn', 'fresh', this.wore !== undefined && !!item);
      this.wore = me.kit;
    }
  }

  /** Everything broken that anybody can mend. */
  #down(s) {
    return this.scenery.stations.filter((st) => (st.what === STATION.bench ? s.shop.vise.broken : st.what === STATION.kitBench ? s.shop.press.broken
      : st.what === STATION.receptacle ? s.regions[st.sector].dead && (s.regions[st.sector].cell || lastLegs(s)) && s.grid > 0
      : st.what === STATION.valve ? s.regions[st.sector].burst : st.what === STATION.strings ? s.regions[st.sector].cut : st.what === STATION.machine && s.regions[st.sector].broken));
  }

  /** What the crew wants back most: a bench, then the pump, then the line it feeds, then whatever is near. */
  #urgent(s, me, kits) {
    const bench = (st) => st.what === STATION.bench || st.what === STATION.kitBench;
    const worth = (st) => (bench(st) ? 0 : st.what === STATION.machine && st.sector === 5 ? 20 : st.what === STATION.valve && s.regions[5].running ? 45 : st.what === STATION.receptacle ? 60 : 90) + away(st, me);
    return this.#down(s).filter((st) => bench(st) !== kits && !(st.what === STATION.valve && s.regions[st.sector].leaking) && !(st.what === STATION.receptacle && s.regions[st.sector].shorting)).sort((a, b) => worth(a) - worth(b))[0];
  }

  #sealedPipe(s) {
    return this.valves.find(({ sector }) => s.regions[sector].burst && !s.regions[sector].leaking);
  }

  /** What to do with a repair kit under one arm. */
  #fit(s, me) {
    const pipe = soundTool(me) === KIT.crimper && this.#sealedPipe(s);
    const st = pipe || this.#urgent(s, me, true);
    if (!st) return ['Return the kit', 'Hang it on the rack.', this.press, ['kit', 'kitBench']];
    if (soundTool(me) !== KIT.wrench && !pipe) return ['Find the wrench', 'Share your kit.', this.actorWith(s, KIT.wrench) ?? this.wall, ['kit', 'wrench']];
    return [`Mend ${this.#name(st)}`, 'Bring a lookout.', st, [st.what === STATION.valve ? PIPE_REPAIR_GEAR : REPAIR_GEAR, fixturePicture(st, this.scenery)]];
  }
  #name(st) { return this.#fixture(this.scenery.stations.indexOf(st)).replace('The ', 'the '); }
  actorWith(s, kit) { return s.actors.find((a) => !a.mimic && a.alive && !a.escaped && soundTool(a) === kit && a.slot !== s.slot); }

  /** Where the next repair kit has to start: with whoever can make one, or with a crimper that works, or one to mend. */
  #crimper(s, me) {
    const carrier = this.actorWith(s, KIT.crimper);
    if (carrier) return ['Find the crimper carrier.', carrier, ['crimper', 'kitBench', 'kit']];
    const floor = s.tools.filter((t) => t.kit === KIT.crimper).sort((a, b) => away(a, me) - away(b, me));
    const sound = soundHook(s, KIT.crimper) ? this.wall : floor.find((t) => t.wear < 1);
    if (sound) return ['Take the crimper.', sound, [...(sound === this.wall ? ['hook'] : []), 'crimper', 'kitBench', 'kit']];
    const worn = s.actors.some((a) => !a.mimic && a.alive && !a.escaped && a.kit === KIT.crimper);
    const broken = s.shop.rack[KIT.crimper - 1] ? this.wall : floor[0] ?? (worn && this.bench);
    if (broken) return ['Mend a broken crimper first.', broken, ['crimper', 'bench', 'kitBench']];
    return ['Find a crimper.', null, ['case', 'crimper', 'kitBench']];
  }

  /** What this miner's tool owes the rest of the crew. */
  #chore(s, me, nearShaft) {
    const hands = this.#urgent(s, me, false), kits = this.#urgent(s, me, true);
    if (soundTool(me) === KIT.wrench && hands) return [`Mend ${this.#name(hands)}`, 'Just the wrench.', hands, ['wrench', 'E + mouse', fixturePicture(hands, this.scenery)]];
    const pipe = soundTool(me) === KIT.crimper && !this.actorWith(s, KIT.wrench) && this.#sealedPipe(s);
    const target = soundTool(me) === KIT.wrench ? kits : pipe;
    if (target) {
      const near = s.kits.toSorted((a, b) => away(a, me) - away(b, me))[0];
      const rack = !s.shop.press.broken && s.shop.kits;
      if (near && (!rack || away(near, me) < away(this.press, me))) return ['Pick up the repair kit', `For ${this.#name(target)}.`, { ...near, kit: true }, ['kit', 'E', gear[me.kit].icon]];
      if (rack) return ['Take a repair kit', `Tap E at the rack for ${this.#name(target)}.`, this.press, ['kitBench', 'E', 'kit']];
      if (soundTool(me) === KIT.wrench) return ['No repair kits', ...this.#crimper(s, me)];
    }
    if (soundTool(me) === KIT.crimper && !s.shop.press.broken && s.shop.kits < KIT_RACK && (nearShaft || kits && !s.shop.kits)) {
      return ['Make a repair kit', `${s.shop.kits} / ${KIT_RACK} on the rack.`, this.press, ['crimper', 'kitBench', 'kit']];
    }
    const repair = benchTool(me.kit, s.me.wear);
    if (nearShaft && repair && !s.shop.vise.broken) return [benchAction(repair, s.me.wear), 'Join one lead.', this.bench, [gear[repair].icon, 'bench']];
    const dry = kits?.sector === 5 && s.stock < 6;
    if (nearShaft && (hands || dry) && !this.actorWith(s, KIT.wrench) && s.shop.rack[KIT.wrench - 1]) return [`${cap(this.#name(hands ?? kits))} is broken`, 'Take the wrench.', this.wall, ['hook', 'E', 'wrench']];
    return null;
  }

  /** Where the cell in this miner's hands belongs. */
  #deliver(s, me) {
    const dark = SECTORS.findIndex((_, i) => i && !s.regions[i].cell && i === sectorAt(this.scenery, me.x, me.z));
    if (s.cores < s.coresNeeded) return ['Fill the lift sockets', dark > 0 && s.grid ? `Or relight ${SECTORS[dark]}.` : 'Behind the lift cage.', this.banks.toSorted((a, b) => away(a, me) - away(b, me))[0], ['cell', 'socket']];
    return ['The lift is powered', 'Relight a room or drop it.', null, ['cell', 'socket', 'lamp']];
  }

  /** The lift is short of cells nobody has seen. */
  #find(s) {
    const prop = s.me.offer === JOB.search && this.#prop(s, s.me.focusId);
    const target = prop && prop.kind !== CRADLE ? propPicture(prop.kind) : 'case';
    return [`Find ${s.toFind === 1 ? 'a power cell' : `${s.toFind} power cells`}`, 'Search with a lookout.', null, searchForCell(target)];
  }

  /** Every cell is accounted for, and the last of them are lighting somebody's way. */
  #region(s, me) {
    const here = sectorAt(this.scenery, me.x, me.z), at = s.regions[here];
    if (here && at.cell) return ['Take the blue cell', s.grid ? 'The lights here go with it.' : 'Find the blue glow.', null, ['socket', 'cell']];
    const left = SECTORS.filter((_, i) => i && s.regions[i].cell);
    return left.length ? ['Bring cells to the lift', list(left), null, ['Hold Tab', 'socket', 'cell']]
      : ['Find the last cells', 'Check the floor and closed cases.', null, ['plan', 'cell']];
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
      if (m.canSignal && m.lure && !m.scanned) {
        if (!m.calling) return ['E', 'Fake a gear tag', 0];
        if (m.lure.focus < 1) return ['E', 'Cancel · Concentrating', m.lure.focus];
        return ['E', m.lure.heard > 0 ? 'Go quiet · A miner heard you' : 'Go quiet · Tag armed', 0];
      }
      if (m.set >= 1) return null;
      if (m.set > 0 && m.set < 1) return m.setting ? ['', `Folding away${slowed}`, m.set] : ['', `Unfolding${slowed}`, 1 - m.set];
      if (m.pounce === 'pin') return ['Left mouse', 'Pin against the wall', 0];
      if (m.pounce === 'shove') return ['Left mouse', 'Shove', 0];
      if (m.pounce === 'dazzle') return ['', 'Get into shade', 0];
      if (m.guarded && m.cooldown > 0 && (this.scenery.awake & AWAKE.wallPin)) return ['', `Ready in ${(Math.ceil(m.cooldown * 10) / 10).toFixed(1)} s`, 0];
      if (m.guarded) return ['', 'Circle behind them', 0];
      if (m.offer === JOB.morph) {
        const p = this.#prop(s, m.focusId);
        if (!p || sameFinish(me, p)) return null;
        return ['E', `Copy the ${p.used ? 'open ' : ''}${KINDS[p.kind].says}`, 0];
      }
      if (m.offer === JOB.sabotage) return ['E', 'Hold to tear it open', 0];
      return m.focus === FOCUS.prop && this.#prop(s, m.focusId)?.kind === CRADLE ? ['', 'You can’t copy a cradle', 0] : null;
    }
    if (m.job === JOB.scan) return ['Hold right mouse', 'Keep facing it', m.jobT];
    const root = aimedRoot(s);
    const signs = root && { spore: root.stage, equipped: soundTool(me) === KIT.drill };
    if (m.job === JOB.uproot) return ['E', 'Drilling · Keep holding', m.jobT, signs];
    const busy = { [JOB.search]: this.#prop(s, m.work?.id)?.kind === CRADLE ? 'Pulling the cell' : 'Searching', [JOB.seat]: 'Seating the cell', [JOB.assemble]: 'Making a repair kit', [JOB.repair]: 'Mending', [JOB.fit]: 'Fitting the collar', [JOB.mine]: soundTool(me) === KIT.drill ? 'Drilling' : 'Mining', [JOB.resupply]: 'Refilling', [JOB.deposit]: 'Loading the cart', [JOB.callLift]: 'Calling the lift' }[m.job];
    if (busy) return ['E', busy, m.jobT];
    if (m.job === JOB.draw) return ['Hold left mouse', 'Spray when ready', m.jobT, signs];
    if (bud && m.job === JOB.spray) return ['', 'Spray cycling', m.jobT, signs];
    if (m.breakaway > 0 || m.job === JOB.pull) return null;
    if (m.againstWall) {
      if (!m.lamp && m.fuel > 0) return ['F', 'Light its face', 0];
      if (m.lamp) return ['', 'Aim the beam at its face', 0];
      return m.charges && me.tool === TOOL.spray ? ['Left mouse', 'Spray it back', 0] : null;
    }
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
      if (this.scenery.awake & AWAKE.wallPin) {
        if (!m.lamp && m.fuel > 0) return ['F', 'Light its face to stop a shove', 0];
        if (m.lamp) return ['', 'Keep the beam on its face', 0];
        if (!m.charges) return ['A or D', 'Stay clear of walls', 0];
      }
      if (!m.charges) return ['', 'Keep facing it', 0];
      if (me.tool !== TOOL.spray) return ['R', m.laden ? `Drop the ${cargo(m)} & draw spray` : 'Draw spray · Keep facing it', 0];
      return ['Left mouse', 'Spray or keep facing it', 0];
    }
    if (m.focus === FOCUS.core) return m.laden ? null : oreRoom(m) < ORE_CAP ? ['', 'Both hooks are full', 0] : ['E', 'Pick up the cell', 0];
    if (m.focus === FOCUS.kit) return m.laden ? null : ['E', 'Pick up the repair kit', 0];
    if (m.focus === FOCUS.tool) {
      const t = s.tools[m.focusId], item = gear[t?.kit];
      if (!item) return null;
      if (m.core || m.ore || m.parts) return ['', `${item.name} · Put down what you’re carrying first`, 0];
      if (me.kit === t.kit && t.wear >= m.wear) return ['', `${item.name} · You have one`, 0];
      return ['E', `${me.kit ? `Swap your ${gear[me.kit].short.toLowerCase()} for the` : 'Put on the'} ${item.name.toLowerCase()} · ${t.wear >= 1 ? condition(t.kit, 1) : item.perk}`, 0, { uses: t.kit }];
    }
    if (m.focus === FOCUS.heap) {
      const lumps = s.heaps[m.focusId]?.lumps ?? 0, room = oreRoom(m);
      if (room <= 0) return ['', m.harnessed && !m.parts ? 'Both hooks are full' : 'Your arms are full', 0];
      return ['E', `Pick up ${Math.min(lumps, room)} ${m.ore ? 'more ' : ''}richium`, 0];
    }
    if (m.offer === JOB.uproot) return ['E', 'Hold to drill out the root', 0, signs];
    if (root && !m.offer) {
      if (m.laden) return ['Q', 'Put down your load first', 0, signs];
      if (signs.equipped) return ['', 'Get close and aim at the foot', 0, signs];
      if (!root.inCone) return ['', 'Get closer to spray or drill', 0, signs];
    }
    if (bud && !m.laden && (!m.offer || me.pitch < -0.42)) {
      const label = bud.stage === 1 ? 'Kill the root' : `Shrink spore · ${sprays(bud.stage)} to kill`;
      if (!m.charges) return ['', `Bring a drill or ${sprays(bud.stage)}`, 0, signs];
      return me.tool === TOOL.spray ? ['Left mouse', label, 0, signs] : ['R', 'Draw spray to cut one stage', 0, signs];
    }
    if (m.focus === FOCUS.prop) {
      const p = this.#prop(s, m.focusId);
      if (!p) return null;
      const { used } = p;
      // The same words whatever is really standing there.
      const canScan = m.scan === m.focusId && !s.cleared.some((c) => c.handle === m.focusId);
      if (p.tag > 0) return ['', 'Mimic · Keep facing it', 0];
      if (p.kind === CRADLE) {
        const home = sectorAt(this.scenery, p.x, p.z) === 0;
        if (m.offer === JOB.seat) return ['E', home ? 'Seat the cell for the lift' : s.grid ? 'Seat the cell and light this region' : 'Seat the cell. No grid, no lights', 0];
        const dead = !home && s.regions[sectorAt(this.scenery, p.x, p.z)].dead;
        if (m.offer) return ['E', home ? 'Take the cell back out' : dead ? 'Pull the cell. It’s lighting nothing' : 'Pull the cell. The lights here go with it', 0];
        return ['', used ? 'Empty cradle · Takes a cell' : home && s.lift ? 'The lift has hold of it' : home && m.core ? 'This one’s full. Find an empty socket'
          : m.laden ? 'Your hands are full' : 'Both hooks are full', 0];
      }
      if (m.offer) {
        return ['E', `Search the ${KINDS[p.kind].says}`, 0, canScan ? { scan: true } : null];
      }
      if (!KINDS[p.kind].opens) return null;
      return ['', used ? 'Already empty' : 'Hands full', 0, !used && canScan ? { scan: true } : null];
    }
    if (m.focus === FOCUS.vein) return m.offer ? ['E', soundTool(me) === KIT.drill ? 'Hold to drill' : 'Hold to mine', 0] : m.laden ? ['', 'Your hands are full', 0] : ['', 'Too deep for a pick', 0, { needs: ['drill'] }];
    if (m.focus === FOCUS.station) {
      const st = this.scenery.stations[m.focusId];
      if (st.what === STATION.valve) {
        const pipe = s.regions[st.sector], wrong = fault(st, s);
        if (m.offer === JOB.seal) return ['E', soundTool(me) === KIT.wrench ? 'Shut valve · Half the turns' : 'Hold to shut the valve', 0, wrong];
        if (m.offer === JOB.repair) return ['E', 'Hold to mend the pipe · Uses the kit', 0, wrong];
        if (m.offer === JOB.fit) return ['E', 'Fit a collar · Stops gas damage', 0, { fit: fixturePicture(st, this.scenery) }];
        if (m.offer === JOB.resupply) return ['E', 'Fill one spray from the line', 0];
        if (pipe.leaking) return ['', `Put down the ${cargo(m)} to shut this valve`, 0, wrong];
        if (pipe.burst) return ['', 'Spray pipe', 0, wrong];
        return ['', 'Spray pipe', 0];
      }
      if (st.what === STATION.receptacle) {
        const wrong = fault(st, s);
        if (m.offer === JOB.seal) return ['E', soundTool(me) === KIT.wrench ? 'Cut off short · Half the turns' : 'Hold to cut off the short', 0, wrong];
        if (m.offer === JOB.repair) return ['E', 'Hold to mend the cradle · Uses the kit', 0, wrong];
        return ['', wrong?.needs[0] === 'hand' ? `Put down the ${cargo(m)} to cut this off` : 'Cradle', 0, wrong];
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
        return ['', s.toFind ? `Lift · ${s.toFind} cell${s.toFind === 1 ? ' is' : 's are'} still under lids` : 'Lift', 0];
      }
      if (st.what === STATION.cart) return ['', 'Ore cart', 0];
      if (st.what === STATION.resupply) return ['', m.charges < m.fullCharges ? 'Spray tank' : 'You’re fully stocked', 0];
      const { name, does, gives } = MACHINES[st.sector];
      if (s.regions[st.sector].broken) return ['', `${name} · ${does}`, 0];
      return ['', `${name} · ${gives}`, 0];
    }
    return null;
  }

  /** `watch` is who a dead player is looking at. */
  update(dt, view, renderer, watch, needsMouse) {
    const { snap: s, actors } = view, me = actors.get(s.slot);
    if (!me) return;
    for (const e of view.events) this.react(e, view);
    const m = s.me, alive = me.alive && !me.escaped;
    const working = alive && m.work && !s.outcome;
    this.root.className = me.mimic ? 'mimic' : !me.alive ? 'miner dead' : working ? 'miner working' : 'miner';
    this.#unveil(s, me, renderer, working);
    if (working) {
      const what = m.job === JOB.seal ? this.scenery.stations[m.work.id].what : undefined;
      const canDraw = m.charges > 0 && me.tool !== TOOL.spray && !m.laden;
      this.mechanism.draw({ ...(view.work ?? m.work), what }, this.#workName(s, me), canDraw, soundTool(me));
    }

    this.dash.draw(s, this.scenery, me.mimic);
    // A hold has that corner of the screen to itself.
    this.#say('#fault', m.held || m.contest || m.grip !== GRIP.open || m.latch >= 0 ? '' : !s.grid ? `Blackout · ${me.mimic ? 'You grow stronger' : 'Hunters grow stronger'}` : '');
    const rescue = s.actors.find(a => a.sprayRescue);
    const bud = s.clouds.find(c => c.sighted && c.inCone) ?? s.clouds.find(c => c.inCone);
    const [main, note, target, route] = alive ? this.#task(s, me, rescue) : ['', ''];
    this.#say('#task-main', main);
    this.#say('#task-note', note);
    this.#route('#task-route', route);
    this.#dispatch(dt, view, route);

    const told = alive && !m.held ? this.#prompt(s, me, rescue, bud) : null;
    // "Already empty" is no thing to say to somebody who has just emptied it.
    let p = renderer.find.on && !told?.[0] ? null : told;
    if (needsMouse && alive && !s.outcome) p = ['Left mouse', 'Click to look around', 0];
    // Standing at a place says the same of it as looking at it from afar.
    const here = p && !me.mimic && !p[3]?.uses && !p[3]?.rack && m.job === JOB.none && !rescue && !m.guarding && !m.againstWall && m.focus === FOCUS.station && !peg[this.scenery.stations[m.focusId].what] ? describe(this.scenery.stations[m.focusId], s, this.scenery, me) : null;
    this.#class('#prompt', 'on', p);
    this.#class('#prompt', 'spore', p?.[3]?.spore);
    this.#class('#prompt', 'breakaway', me.mimic && m.breakaway > 0 && m.job === JOB.none);
    const changing = changingShape(m.job) || (m.set > 0 && m.set < 1 && !p?.[0]);
    this.#class('#prompt', 'copy', me.mimic && (changing || m.offer === JOB.morph || m.canSignal && p?.[0] === 'E'));
    if (p) {
      const action = m.job || m.offer;
      const hold = p[0] === 'E' && action && ![JOB.morph, JOB.equip, JOB.kit, JOB.pull].includes(action);
      const hands = hold && ![JOB.deposit, JOB.uproot, JOB.sabotage].includes(action)
        && !(action === JOB.mine && soundTool(me) === KIT.drill);
      showGesture($('#prompt kbd'), hands ? 'E + mouse' : hold ? 'Hold E' : p[0]);
      this.#say('#prompt > span', p[1] ?? '');
      this.#say('#prompt div', needsMouse ? '' : wanted(p[3], here), true);
      $('#prompt i').style.scale = `${p[2]} 1`;
    }
    $('#cross').hidden = !alive || m.held === HELD.grappled || m.grip !== GRIP.open
      || (me.mimic && m.set > 0.5 && m.prey < 0);
    this.#class('#cross', 'hot', p?.[0] && !me.mimic);
    this.#class('#cross', 'prey', me.mimic && m.prey >= 0 && m.cooldown <= 0 && m.grip === GRIP.open);
    this.#burn(m, me, alive);

    if (me.mimic) {
      this.#say('#shape', me.native ? STRAINS[me.strain] : cap(KINDS[me.kind].says) + (me.used ? ', opened' : ''));
      $('#blend').hidden = me.native;
      $('#sonar').hidden = me.native || s.landingIn > 0;
      // The darker it is, the faster it goes.
      $('#dark').hidden = m.set >= 1 || !alive;
      $('#dark').style.setProperty('--v', 1 - me.exposure);
      $('#blend').style.setProperty('--v', m.blend);
      $('#sonar').style.setProperty('--v', 1 - m.sonar);
      const roots = s.clouds.filter(c => c.own && c.stage);
      const mature = roots.filter(c => c.stage === 3).length;
      this.#say('#roots', roots.length > 1 ? `${roots.length} roots · ${mature} mature`
        : roots.length ? `1 root · Stage ${roots[0].stage}` : '');
      const ringing = m.ringing > 0 && !m.repelled && m.grip === GRIP.open;
      $('#ringing').hidden = !ringing;
      if (ringing) this.#say('#ringing', `False echoes · ${Math.ceil(m.ringing)}s`);
      const lid = !me.native && KINDS[me.kind].opens;
      let choices = '';
      let state = m.seen ? 'Someone is watching you' : 'Space to hide · R to shed';
      if (m.tag > 0) state = `Marked for ${Math.ceil(m.tag)}s`;
      else if (m.seized) state = 'Can’t grab, copy or set';
      else if (m.grip !== GRIP.open) state = '';
      else if (m.job === JOB.spring) state = 'Committed to the spring';
      else if (m.set >= 1) {
        state = m.still ? 'Still' : 'Settling';
        if (lid) {
          const icon = svg(m.still ? 'clear' : 'wait');
          choices = `<span class="posture">${icon}${state}</span>` + shellKeys(disguise(me.kind), me.used, true);
        } else state += ' · Space to get up';
      } else if (changingShape(m.job)) state = 'Rooted · Spray interrupts';
      else if (m.guarded) state = me.native && !(this.scenery.awake & AWAKE.wallPin) ? 'Bare · Circle behind' : 'Too close to set';
      else if (m.noRoom) state = 'No room to set';
      else if (m.setting) state = 'Space to cancel';
      else if (m.set > 0) state = 'Space to fold again';
      else if (lid && !m.seen) choices = shellKeys(disguise(me.kind), me.used, false);
      else if (me.native && !m.seen) state = me.exposure > DIM ? 'Bare · Light bites harder' : 'Bare · Fast in the dark';
      this.#say('#state', choices || state.replace(/\b(Space|F|R)\b/g, key => `${gesture(key)}<span class="spoken">${key}</span>`), true);
      const hold = m.scanned && alive;
      this.#class('#breath', 'on', hold);
      if (hold) drawBreath($('#breath'), m);
    } else {
      $('#fuel').style.setProperty('--v', m.fuel / 100);
      this.#class('#fuel', 'low', m.lowFuel);
      this.#class('#fuel', 'burning', m.lamp);
      let lamp = m.lamp ? 'Lamp on' : 'Lamp off';
      if (m.lamp && m.lowFuel) lamp = 'Lamp low · Switch off';
      else if (!m.lamp && m.belowSpare && !m.held) lamp = me.sprint ? 'Lamp off · Walk for fuel' : 'Lamp off · Recovering';
      this.#say('#lamp span', lamp);
      this.#class('#lamp', 'low', m.lamp && m.lowFuel);
      this.#class('#lamp', 'lit', m.lamp);
      if (this.lampWas && !m.lamp && m.fuel < 1) this.feed('Your lamp is out of fuel', 'bad', 'Empty', 'fuel', 'refill');
      this.lampWas = m.lamp;
      this.#say('#charges', pips(m.charges, Math.max(m.fullCharges, m.charges)), true);
      this.#spray(m, me);
      $('#flares').parentElement.hidden = !m.flares && !(this.scenery.awake & AWAKE.flares);
      this.#say('#flares', `${m.flares} · <kbd>G</kbd> Throw`, true);
      const wears = this.scenery.awake & AWAKE.toolWear && me.kit && soundTool(me) !== KIT.wrench;
      this.#worn(s, m, me, wears);
      this.#say('#fumes', m.gas > 0.02 ? (wears && !me.broken ? 'Gas corroding your tool' : 'Gas · Suit sealed') : '');
      this.#say('#carry', m.parts ? `${svg('kit')}Carrying a repair kit` : (m.core ? svg('cell') : '') + (m.ore ? svg('heap') : '')
        + (m.harnessed ? (m.core || m.ore ? `On your harness: ${haul(m)}` : '') : m.core ? 'Power cell · Too heavy to run' : m.ore ? `${m.ore} richium · Too heavy to run` : ''), true);
      $('#carry').style.color = m.parts ? NEEDS.kit.ink : '';
      this.#class('#breath', 'on', false);
    }
    this.#pod(dt, view, me, alive);
    this.#alarm(s, me, alive);
    this.#tug(dt, view, me, alive, renderer);
    this.#scanner(dt, s, me);
    this.#waymarks(dt, s, me, renderer, target);
    this.#labels(s, me, actors, renderer, target);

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
    if (this.mapOn) drawMap($('#map'), $('#pipe-plan'), this.scenery, s, me, actors, (a) => this.name(a), renderer.air.texture, target);
  }

  /** Eyes and hands can be on different props. Both see the same disguise. */
  #prop(s, id) { return propAt(this.scenery, s, id); }

  #workName(s, me) {
    const m = s.me;
    if (m.job === JOB.search || m.job === JOB.seat) return KINDS[this.#prop(s, m.work.id).kind].says;
    if (m.job === JOB.mine) return `Richium · ${yields(s.veins[m.work.id], false)} loose`;
    if (m.job === JOB.resupply) return 'Resupply';
    if (m.job === JOB.callLift) return 'Call lift';
    if (m.job === JOB.rebuild) return gear[benchTool(me.kit, m.wear)]?.name ?? 'Repair bench';
    if (m.job === JOB.assemble) return 'Repair kit';
    const st = this.scenery.stations[m.work.id];
    if (m.job === JOB.repair && st.what !== STATION.machine && st.what !== STATION.valve) return this.#fixture(m.work.id).slice(4);
    if (m.job === JOB.repair || m.job === JOB.seal || m.job === JOB.fit) return SECTORS[st.sector];
    return MACHINES[st.sector].name;
  }

  /**
   * The bud that grows under a hunter's shell. It has no name and no number on it: it swells, beats faster and opens,
   * and only then says which key it wants.
   */
  #pod(dt, view, me, alive) {
    const m = view.snap.me, pod = this.pod, box = $('#pod');
    const growing = me.mimic && alive && !me.native && m.set >= 1 && !view.snap.outcome && !view.snap.landingIn;
    const v = growing ? m.incubation : 0;
    // Getting up lets it wither where it was. Planting takes it away.
    const planted = pod.v >= 1 && growing && v < 0.5;
    if (!growing && pod.v > 0.04 && !pod.lost) pod.lost = 1.2;
    if (growing) pod.lost = 0;
    pod.lost = Math.max(0, (pod.lost ?? 0) - dt);
    box.hidden = !growing && !pod.lost;
    const ripe = v >= 1, stage = ripe ? 3 : v > 0.66 ? 2 : v > 0.25 ? 1 : 0;
    if (growing) {
      if (stage > pod.stage) view.events.push({ what: 'budding', a: -1, b: stage, x: 0, z: 0 });
      if (stage !== pod.stage || !pod.v) pod.fade = 2.6;
      pod.stage = stage;
      box.style.setProperty('--v', v.toFixed(2));
      // A heart that changes pace jumps, so it changes only with the stage.
      box.style.setProperty('--beat', `${[2.4, 1.6, 0.95, 1.3][stage]}s`);
    } else if (!pod.lost) pod.stage = 0;
    if (planted) pod.stage = 0;
    pod.v = growing ? v : pod.lost ? pod.v : 0;
    pod.fade -= dt;
    const want = `${ripe ? m.site ? 'ripe' : 'ripe blocked' : pod.fade > 0 ? '' : 'quiet'}${pod.lost ? ' lost' : ''}`.trim();
    if (box.className !== want) box.className = want;
    this.#say('#pod span', ripe ? (m.site ? 'Plant it' : 'Look at clear ground') : ['Something stirs under your shell', 'It’s growing', 'Nearly ripe'][stage]);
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
    else if (me.tool !== TOOL.spray) {
      if (m.laden) state = '<kbd>R</kbd> Drop & draw';
      else state = m.job || me.tool === TOOL.pick ? '<kbd>R</kbd> Draw' : '<kbd>R</kbd> or scroll';
    }
    this.#say('#can', state === 'Ready' ? `${gesture('Left mouse')} Ready` : state, true);
    this.#class('#can', 'ready', state === 'Ready');
  }

  /** The contest over somebody caught. The bodies show which way it goes, and the edge of the view glows on the side to swing to. Both edges light up while it goes well, and beat with every heave that works. */
  #tug(dt, { snap: s, swing: recorded }, me, alive, renderer) {
    const c = alive ? s.me.contest : null, box = $('#tug');
    this.#class('#tug', 'on', c);
    if (!c) return void (this.pulled = this.way = 0);
    const hive = me.mimic, caught = !!s.me.held, { way, much } = urge(c, hive, recorded ?? this.way);
    this.way = way;
    const blend = this.pulled ? ease(10, dt) : 1;
    const glow = (side) => (!caught && way === side ? much : 0);
    for (const [name, side] of [['--left', -1], ['--right', 1]]) {
      const now = +box.style.getPropertyValue(name) || 0;
      box.style.setProperty(name, (now + (glow(side) - now) * blend).toFixed(3));
    }
    const feel = renderer.purchase;
    box.style.setProperty('--well', (feel.on * (0.45 + 0.55 * feel.stay)).toFixed(3));
    box.style.setProperty('--beat', feel.beat.toFixed(3));
    this.#class('#tug', 'hive', hive);
    this.pulled += dt;
    // The words go once you have the hang of it.
    this.#class('#tug', 'known', this.pulled > 6);
    const swing = !caught && much > 0 ? (way < 0 ? 'Mouse ←' : 'Mouse →') : '';
    showGesture($('#swing'), swing);
    this.#say('#tug p span:last-child', caught ? 'They’re pulling you out' : hive ? 'Hold on' : 'Pull free');
    const hint = hive ? 'Swing against the pull' : 'Follow the swing';
    this.#say('#tug strong', caught ? '' : feel.on > 0.5 ? 'Stay there' : hint);
  }

  #alarm(s, me, alive) {
    const m = s.me;
    let a = null;
    const escaping = alive && !me.mimic && m.breakaway > 0;
    if (escaping) a = ['Get clear!', '', m.breakaway, ['freed', 'run']];
    if (alive && m.againstWall) a = ['Off the wall!', 'Sidestep before the next pounce', m.againstWall, ['A or D', 'run']];
    if (alive && m.held === HELD.snared) {
      const left = 1 - m.squeeze;
      if (m.job === JOB.spray) a = ['Trigger down', '', left, ['spray', 'Wait']];
      else if (!m.charges) a = ['No spray!', 'Duck behind rock or a locker', left, ['dry', 'run', 'locker']];
      else if (m.job === JOB.draw) a = ['Hold left mouse!', '', left, ['Hold left mouse', 'spray']];
      else if (me.tool !== TOOL.spray) a = ['Draw spray!', 'R then hold left mouse', left, ['R', 'Hold left mouse', 'spray']];
      else a = ['Spray it!', 'Left mouse', left, ['Left mouse', 'spray']];
    }
    if (alive && m.held === HELD.grappled) {
      a = ['Held fast', 'A teammate can spray or pull you free', 1 - m.squeeze, ['miner', m.contest ? 'hand' : 'spray', 'freed']];
    }
    if (alive && m.grip === GRIP.snare) a = ['Pulling them in', '', m.gripT, ['back', 'grip']];
    if (alive && m.grip === GRIP.grapple) {
      a = m.contest ? ['Feeding slowly', '', m.gripT, ['hand', 'Mouse', 'grip']]
        : ['Feeding', 'Watch for rescuers', m.gripT, ['grip', 'Wait', 'lost']];
    }
    if (alive && m.grip === GRIP.digest) a = ['Digesting', '', m.gripT, ['lost', 'Wait']];
    const touched = alive && me.mimic && m.latch >= 0;
    if (touched) a = ['Hands on the latch', m.latch >= 0.8 ? 'Last pull. Stay still!' : 'Stay still…', m.latch, ['bolt', 'Wait', 'grip']];
    this.#class('#alarm', 'on', a);
    this.#class('#alarm', 'breakaway', escaping);
    this.#class('#alarm', 'committed', touched || m.grip !== GRIP.open || m.held === HELD.grappled);
    if (!a) return;
    this.#say('#alarm-main', a[0]);
    this.#say('#alarm-note', a[1]);
    this.#route('#alarm-route', a[3]);
    $('#alarm > i').style.scale = `${a[2]} 1`;
  }

  #scanner(dt, s, me) {
    const t = this.trace, busy = s.me.job === JOB.scan;
    $('#trace').hidden = !!s.me.held || !!s.me.work;
    if (s.me.held || s.me.work) t.result = null;
    t.t += dt;
    const on = !me.mimic && me.alive && (busy || (t.result && t.t < 2.2));
    this.#class('#trace', 'on', on);
    this.#recovery(s.me.sweep, me.yaw, on || !me.alive || s.outcome || s.me.held || s.me.work);
    if (!on) return;
    drawTrace($('#trace'), s, t);
  }

  #recovery(sweep, yaw, busy) {
    $('#sweep').hidden = !sweep;
    $('#servo').hidden = !sweep?.boost;
    $('#bearing').hidden = !!busy || !sweep?.left;
    if (!sweep) return;
    const cells = pips(Math.floor(sweep.charge), sweep.capacity);
    const refill = sweep.next ? `<small>+${Math.ceil(sweep.next)}s</small>` : '';
    const region = SECTORS[sweep.sector];
    this.#say('#sweep > span', `${cells}${region ?? 'Cell / drill'}${refill}`, true);
    if (sweep.boost) {
      this.#say('#servo span', servoSpeed(sweep));
      this.#say('#servo strong', `${Math.ceil(sweep.boost)}s`);
      $('#servo .remaining').style.strokeDashoffset = sweep.boostDuration ? 1 - sweep.boost / sweep.boostDuration : 0;
    }
    if (busy || !sweep.left) return;
    this.#class('#bearing', 'quiet', sweep.bearing === null);
    this.#say('#bearing b', sweepLabel(sweep, yaw));
    if (sweep.bearing === null) {
      this.#say('#bearing span', 'Move and sweep again');
      return;
    }
    const angle = yaw - sweep.bearing;
    $('#bearing g').setAttribute('transform', `rotate(${angle * 180 / Math.PI})`);
    this.#say('#bearing span', region ? `${region} · Hold Tab for the area` : 'Hold Tab for the search area');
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
      add(x, 0.04, z, `G · ${range} m`, 'seed', undefined, { icon: 'spore', ink: '#8cffc8' });
    }
    for (const c of s.clouds) {
      if (c.kind !== GAS.spore || !c.stage || Math.hypot(c.x - me.x, c.z - me.z) > 7) continue;
      if (!me.mimic && (!c.inCone || c.sighted || c.drilling) || renderer.game.reach(me.x, me.z, c.x, c.z) < 0.95) continue;
      add(c.x, 0.38 + c.stage * 0.2, c.z, (c.own ? 'Yours ' : '') + '●'.repeat(c.stage), me.mimic ? 'kin' : 'call');
    }
    for (const a of actors.values()) {
      if (a.slot === s.slot || !a.alive || a.escaped) continue;
      const d = Math.round(Math.hypot(a.x - me.x, a.z - me.z));
      const { x, z } = a.mimic ? a : renderer.crew.position(a.slot);
      if (!me.mimic && !a.mimic) {
        if (a.held === HELD.grappled) s.me.job !== JOB.pull && add(x, 1.7, z, `${this.name(a)}, ${d} m`, 'help');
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
    this.marked = false;
    if (me.mimic || !me.alive || s.outcome || this.mapOn || m.held || m.againstWall || m.work || m.guarding || m.contest || s.lift === LIFT_STATE.open) return this.ways.draw();
    const reading = m.focus !== FOCUS.none || m.job === JOB.scan || !!aimedRoot(s);
    const marks = waymarks(s, this.scenery, me, target).filter(({ at }) => !(m.focus === FOCUS.station && this.scenery.stations[m.focusId] === at));
    this.marked = marks.some((k) => k.goal);
    this.ways.draw(arrange(marks, innerWidth, innerHeight, ({ x, y, z, d }) => {
      // Settle onto a thing as it comes into view, and lift off it again behind rock.
      const now = d < 14 && renderer.game.reach(me.x, me.z, x, z) > 0.95 ? 1 : 0, key = `${x},${z}`, was = this.sight.get(key) ?? now;
      const seen = was + Math.max(-4 * dt, Math.min(4 * dt, now - was));
      this.sight.set(key, seen);
      return { p: renderer.project(x, hang(y, d, seen), z), seen, left: (x - me.x) * Math.cos(me.yaw) - (z - me.z) * Math.sin(me.yaw) < 0 };
    }, !reading), reading, dt);
  }

  /** The mark for the task in hand. */
  #goal(target, s, me, renderer) {
    if (!target || s.outcome || this.mapOn) return null;
    // Its waymark already says what it is and how far. Only a person and the gate have none.
    if (this.marked && target.slot === undefined && target !== this.gate) return null;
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
    } else return null;
    const p = renderer.project(target.x, hang(target.y ? target.y + 0.4 : 2.3, d, target.y ? 1 : 0), target.z);
    const text = `${label}  ${Math.ceil(d)} m`;
    const edge = Math.min(86, innerWidth * 0.25);
    if (!p || p.x < edge || p.x > innerWidth - edge) {
      const left = p ? p.x < edge : dx * Math.cos(me.yaw) - dz * Math.sin(me.yaw) < 0;
      return { x: left ? edge : innerWidth - edge, y: innerHeight * 0.48, text, kind: (left ? 'goal left' : 'goal right') + style };
    }
    // It stays on its place in the mine, and only stops at the edge when you look clean over or under it.
    const high = p.y - 26, y = Math.max(innerHeight * TOP, Math.min(innerHeight * FOOT, high));
    return { x: p.x, y, text, kind: (high < y ? 'goal up' : 'goal pin') + style };
  }
}

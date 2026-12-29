# 15. Information rules

What each side may know. The game is about doubt, so a leak here is a bug in the design. `core/src/snapshot.rs` enforces it, one snapshot per player.

## Miners

- A set mimic is never listed among the actors. It appears as one more prop.
- [Waymarks](14.4-lift-and-objectives.md#waymarks) mark fixtures, seams and drops already on the plan. Props carry neither marks nor [plates](14.4.1-signs.md). Trust the red ring on an [empty cradle](14.4-lift-and-objectives.md#cells). No mimic can copy one.
- A clear scan is told to the scanner alone, leaves no mark on the prop and [never settles it](14.1-miners.md#scanning). Nor does having been searched, beyond an open lid.
- A roaming mimic is listed only within about 30 metres, holding someone or exposed.
- A hunter's choice of shell is private until it commits. Anyone in view can watch it grow or retreat. Nearby miners hear the click or tear. Only the hunter hears the contractions.
- The reminder to face an attacker with idle hands appears only on a visible, unfolded hunter in front and in reach. During a scan the same advice applies to every prop.
- Turning the graphics down must not show a miner more. Every level draws the haze, so a figure down the passage stands out equally on all of them.
- They hear skittering, setting down, the crack of a spring and sonar, placed in space and muffled by rock.
- Both teams get the same nearby [case calls](14.9-dormant.md#case-calls), sorted by position. Position and time alone drive the sound, rings, map and prompt.
- A [gear sweep](14.9-dormant.md#recovery-tags) gives its user a sector or a miss. Real and false tags share every cue. Only the answering hunter gets a reply. Neither learns the other's identity or position. Boost receipts and timers are private.
- An exposed mimic has an amber outline through walls until its tag fades. The outline follows the shell even if the hunter changes shape or sets during the tag.
- A grappled teammate is outlined in red and named at any distance, because rescue is the point. A miner can see both outlines when the two overlap. A free miner aiming a jet at a hunter in a snare or grapple sees the friend they could free. The cone updates as both move.
- Only the three sides of a [pull](14.8-pulling-free.md) are told its weak side: whoever pulls, the victim and the hunter. Everybody near hears the heaves.
- A miner working a mechanism sees the close-up across most of the screen, with sound and some peripheral vision. Only the operator gets the layout and the clicks of locks and meters. Other players can hear rummaging and individual pick strikes.
- Only after rescue is impossible does the victim alone learn the hunter, its shape, wait and bluff. Spectating dead miners see roaming mimics near any living miner. Disguises hold for them too.
- Anyone close can see what a miner holds and hear the can coming out of its holster. A set hunter sees a small echo from the draw. Only the miner sees the charge counter. Both sides can see a tool on a suit. Only fellow miners see it beside the name. The state of the wall, the benches, the kits on the rack and the spray line is public.

## Mimics

- The screen shows where the rest of the hive is, at any distance. It names miners only when they are close and in view, and the map never shows them.
- The snapshot does carry every miner's position, so a modified client could show them.
- On its legs in the [dark](14.3-light-and-acts.md#dark-sight), a mimic's screen draws out surfaces it could see if they were lit, and ripples from sounds nearby. Nothing shows through rock.
- A roaming hunter receives light exposure for every patch of floor within 12 metres. The screen colours visible ground. A modified client could find headlamps behind rock. Miners never receive this.
- Set, a mimic's screen shows surfaces that sound has touched. Detail and bearing accuracy decline with distance. A sonar wave briefly sharpens the return for the sender. The [renderer](22.4.5-mimic-sight.md#echovision) receives the full geometry.
- Only the folded sender sees [sonar silhouettes](14.2-mimics.md#sonar) through rock. Each gives past position, facing, posture, tool and load without a name, slot or map marker. Setting down a cell leaves it in the image.
- Frightened hearts are sent to mimics only.
- Only the sprayed hunter receives its ringing timer and false footpaths. A path uses open floor and the hunter's view, independent of real miners. The resulting figures have no name, grip, map marker, light or collision. The true sonar pulse is still public.
- Grab marks a valid target in reach. A guard flag explains when a miner facing the hunter blocks setting or grabbing. Another back may be open. “No room to set” is private and gives no name or direction.
- A hidden hunter sees how far a miner has moved its bolt and hears a muffled knock at each turn. If two are trying, only the furthest progress shows. The exterior lock looks and sounds the same as a real one.
- A violet bar on a hive name shows the progress of its snare or meal. The green [breakaway](14.2-mimics.md#hunting-together) timer shows only for the freed miner and hunters whose lunge would otherwise connect. Hands on the latch take priority over the prompt to spring. The miner’s timer is independent of any other hunter, including a hidden one.
- The recovery click after a spray is private. Seared skin is audible in the mine and visible on a bare body. A set mimic never shows or sounds it, whatever light it sits in.
- Everyone sees which regions have a cell and which machines are broken. The lights and the noise give most of it away.
- Gas follows the same floor paths for both sides. A spore announces where it rooted or grew. Its owner, charge and aiming ring stay private. The miner sees fog, hears the pressure jet and gets a cue for a root in spray reach. Looking straight at a live root reveals its stage and tool. A box screens the foot in both checks, including a disguise. Only the opener gets the fuel or flare receipt. The snapshot has how worn a machine is, and no screen gives it. The hive sees the growth through clear air. Tool wear is private in hand and visible on the wall. See [gas](14.7-gas.md).
- Miners see how many sprays the [tank](14.4-lift-and-objectives.md#the-cabinet) holds, and how full a tap is while they stand at it. The sign on the cabinet door tells anyone who can read it, but a mimic gets no gauge.

## Everyone, afterwards

The report shows every hiding place and everyone's path through the mine. The core refuses to write it while the match is still being played.

## Bots

Bots play by what a person could know. A miner remembers lids by location and steers around the footprints of nearby props it has seen, including those without lids. A tall prop can hide another from view. Turning away while a hunter gets up leaves a stale lead until the miner looks back. A case call gives a location through rock. Only looking gives the shape. A miner is not told where another is going, or [what they look after](22.7.4-roles.md). What a miner thinks about [where the hunters are](22.7.1-hunches.md) comes from its own eyes and ears and the crew's feed, and an imagined noise worries it as much as a real one.

A hunter can see a helmet turning or infer a direction from two footsteps. Letting the miner go quiet and turn a corner leaves the hunter following the last sound. A hunter considers the charge in a can private even after it sees a worker draw. The hive shares catches and coordinates cuts. See [the bots](22.7-bots.md#perception-limits) for approximations.

## On a server

A miner's browser is not told which props are copies, and nor is a modified one. [15.1](15.1-private-matches.md) says how a match on a server is kept private, and what still gets out. Read it before adding to a miner's snapshot.

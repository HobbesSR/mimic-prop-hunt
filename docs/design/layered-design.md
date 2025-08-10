# Mimic Hunt – Layered Design and Requirements (Living Doc)

Caution: Any concrete numbers below are examples to aid implementation, not hard requirements. Use them to seed testing; tune as needed. This document organizes features into stages from a minimal playable loop to richer layers.

## Project Goals
- Build a tense, asymmetric "reverse prop hunt" where Mimics (props) stalk Hunted (players) under time and information pressure
- Keep MVP lean and iterate quickly in Garry's Mod
- Gate complexity behind server cvars so features can be toggled during playtests

## Stage A – Playable Skeleton (what exists now)
Minimal loop to run solo, validate round flow and disguise/freeze behavior.

Requirements
- Teams and Round Flow
  - Teams: Hunters, Mimics; round states WAIT → PLAY → POST → restart
  - Win checks: last team standing or time expiry ends round
- Mimic Control & Freeze-on-Sight
  - Mimic entity controlled by Mimic players; freezes movement when in Hunter line-of-sight
  - Client indicator for "seen" state (only visible to the owning Mimic)
- Basic HUD
  - Round state and time remaining; team readout
- Developer QoL (single-PC testing)
  - ConVars: mh_singleplayer_dev (bypass empty-team auto-wins), mh_force_seen (simulate being seen)
  - Commands: mh_join_hunters, mh_join_mimics, mh_restart_round, mh_disguise

Examples (not prescriptive)
- Round: 20 s setup, 300 s play
- Speeds: Hunter 320/160 (run/walk); Mimic 240/120 while controlling entity

Acceptance
- Can start single-player, switch teams, disguise as props, and observe freeze-on-sight
- Round starts, ends on timer, and restarts without errors

## Stage B – Core Mechanics (Phase 0 MVP)
Adds the core resource/time/information triangle while staying lean.

Requirements
- Dread Timer
  - Global countdown that can be extended by objectives (e.g., Core delivery)
- Fuel (Hunted)
  - Resource that powers sprint/scan; drains while sprinting; refills at Base
- Repellent (Hunted SWEP)
  - Short-cone spray that identifies Mimics and breaks Snare/Grapple; limited charges
- Check (Proactive Scan)
  - Channel on a prop; if Mimic → reveal/tag briefly; else reduce Paranoia (optional UI)
- Mimic Attack Chain
  - Snare (wind-up) → Grapple (immobile) → Eat (eliminate) with clear telegraphs; teammate rescue via Repellent
- Objectives
  - Power Cores: collect and deliver; minimal Task samples (1–2) that force prop interaction

Examples
- Round base time: 8–10 min; Core delivery +60 s (cap +240 s)
- Repellent: 2.8 m, 55°, 0.35 s cast, 3 charges/can, applies a 10 s "Residue" debuff on Mimics
- Snare/Grapple: 1.2 s → 3.0 s; solo escape costs 2 charges (1.0 s self-cast)

Toggles
- sv_cvars (proposed): mh_enable_fuel 1, mh_enable_repellent 1, mh_enable_check 1

Acceptance
- Hunted can sprint with Fuel, scan, use Repellent to save teammates; Mimics can snare/grapple/eat
- Delivering Cores extends Dread Timer; match ends when timer or win conditions hit

## Stage C – Lighting-as-Clock and Acts (Power Curve)
Introduce ambient dimming, sector blackouts, and a 3-act balance curve.

Requirements
- Ambient Dimming & Sector Blackouts
  - Global ambient level lerps down over time; N sectors can black out at thresholds
- Acts (Stage multipliers)
  - Act I (Hunters edge) → Act II (parity) → Act III (Mimics pressure)
  - Server applies simple multipliers to movement, snare times, repellent charges by act

Examples
- Light Stages (ambient; blackout count):
  - Act I: 1.00, 0; Act II: 0.70, 1; Act III: 0.50, 3
- Act Multipliers (subset):
  - [1]: hunter_speed x1.00, repel 4, snare 1.3 s, mimic 150/seen 120
  - [2]: hunter_speed x0.98, repel 3, snare 1.1 s, mimic 160/seen 125
  - [3]: hunter_speed x0.96, repel 2, snare 0.9 s, mimic 170/seen 130

Toggles
- mh_enable_lightclock 1, mh_enable_acts 1

Acceptance
- Visual dimming communicates time pressure; act transitions adjust simple parameters and are announced

## Stage D – Perception Layer: Mimic Vision & Set/Roam
Change how Mimics perceive the world without raw wallhacks.

Requirements
- Two Mimic States
  - Roam: normal (3rd-person chase cam), Blend meter UI (optional)
  - Set: stationary; Echovision (sound-as-vision) with optional Active Sonar; commit time to Set/Unset
- Echovision Pings
  - Footsteps/doors/tasks emit short-lived pings visible to Mimic clients; respect occlusion

Examples
- Set cast: 0.5 s in / 0.4 s out; view clamp ±30° yaw
- Active Sonar: 9 m radius, 0.9 s reveal, 6 s cooldown; audible to nearby Hunted
- Ping radii: footsteps 700u/1.2 s, doors 900u/1.6 s

Toggles
- mh_mimic_echovision 0/1, mh_set 0/1

Acceptance
- Mimics can choose Roam vs Set; Echovision provides meaningful but fair info

## Stage E – Deception Layer: Puppet Mini‑Game
Reward convincing disguise near interactables.

Requirements
- Puppet Mini‑Game (Mimics)
  - While Set and disguised as an interactable, maintain deception for a short window while Hunted channels
  - Success: next attack on that victim upgrades to instant Grapple (skip Snare)
  - Failure: obvious tell + temporary Reveal tag on the Mimic

Examples
- Puppet duration target 3.0 s; Focus resource drains while active; Probe (Hunted) can spike difficulty

Toggles
- mh_mimic_mini 0/1

Acceptance
- When enabled, Puppet affects ambushes without becoming mandatory for MVP

## Stage F – Example Scenario: "Richium Run" (Asteroid Mine)
Note: This is a theme/example to demonstrate how objectives can compose; not required by the base design.

Concept
- Miners must deliver N Power Cores to charge an elevator and meet a Richium quota Q while lights fail

Elements
- Resource sinks for Cores: Elevator (win), Main Manifold (slow dimming), Sector Nodes (relight locally)
- Richium veins (channel to mine; carry penalty); deliver to elevator/refinery to count toward Q
- Sector sabotage (Mimics) and brief surges on Core delivery (Hunted)

Example Numbers
- Spawn 6 Cores; Elevator needs 4; Quota Q = 12 units; Sector relight 90 s per Core

## Stage G – Stretch Mechanics and Balance Levers
- Hunter tools: Pulse Ping, Flares/Worklights
- Mimic toys: Ambush Prime, Sabotage, small per‑act perks
- Balance knobs: snare timings, repellent charges/ranges, tag durations, light radii/cadence

## Developer Experience & Testing
- Single‑PC: mh_singleplayer_dev 1; mh_force_seen 1 to simulate LoS; mh_join_*; mh_restart_round
- Headless: dedicated server with simple bots or scripted events; use lua_openscript* for hot reloads
- Logging/telemetry: count snare/grapple/save events; time spent in acts; Core/task completions; feature toggles

## Glossary
- Dread Timer: global countdown acting as the primary clock
- Residue: temporary debuff applied to Mimics after Repellent
- Set/Roam: Mimic stationary vs mobile perception states

## Change Control
- This is a living document; prefer incremental commits per stage/feature
- Treat “Examples” as starting points; record tuned values from playtests in a separate tuning log


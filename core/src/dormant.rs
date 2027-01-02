//! Match rules and the flags stored in films. See docs/14.9-dormant.md for opt-in rules.
//! Older recordings still need the exact set that determined the fixtures and the loot.
use crate::map::Station;

/// The rules in one match, with stable bit numbers across recordings.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Awake(pub u32);

impl Awake {
    /// Gas wears out tools and each cut wears the drill. Loaded straps also wear on a run.
    pub const TOOL_WEAR: Self = Self(1);
    /// Excavation's bulbs hang from a board of their own, which gas and claws can break.
    pub const LIGHT_BOARD: Self = Self(2);
    /// Two flares each, and another at the cabinet.
    pub const FLARES: Self = Self(4);
    /// Some lids hold a full can of spray.
    pub const SPARE_CANS: Self = Self(8);
    // 16 was a rule that has gone. Recordings keep these numbers, so do not use it again.
    /// The harness and the drill hang on the tool wall from the start, with one more of each under a lid.
    pub const FULL_WALL: Self = Self(32);
    /// A charged recovery scanner, tags a settled hunter can fake and personal caches.
    pub const SALVAGE: Self = Self(64);
    /// Every box starts shut, the Shaft has none, and no two dead ends need hold the same.
    pub const SHUT_LIDS: Self = Self(128);
    /// A second frontal pounce can pin a miner against rock in the dark.
    pub const WALL_PIN: Self = Self(256);
    pub const ALL: Self = Self(495);
    /// New shifts in the game, on a server and in the simulator.
    pub const PLAYED: Self = Self(Self::SALVAGE.0 | Self::TOOL_WEAR.0 | Self::SHUT_LIDS.0 | Self::WALL_PIN.0);

    const NAMES: [(&str, Self); 9] = [
        ("tool-wear", Self::TOOL_WEAR), ("light-board", Self::LIGHT_BOARD), ("flares", Self::FLARES), ("spare-cans", Self::SPARE_CANS),
        ("full-wall", Self::FULL_WALL), ("salvage", Self::SALVAGE), ("shut-lids", Self::SHUT_LIDS), ("wall-pin", Self::WALL_PIN), ("all", Self::ALL),
    ];

    pub fn has(self, rule: Self) -> bool {
        self.0 & rule.0 == rule.0
    }

    /// Older links and command lines can still ask to add rules to the current shift.
    pub fn with_defaults(self) -> Self {
        Self(Self::PLAYED.0 | (self.0 & Self::ALL.0))
    }

    /// Names joined by commas, as the simulator takes them.
    pub fn named(list: &str) -> Result<Self, String> {
        list.split(',').try_fold(Self(0), |sum, name| {
            let (_, rule) = Self::NAMES.iter().find(|(n, _)| *n == name)
                .ok_or_else(|| format!("no rule called {name}. There are {}", Self::NAMES.map(|(n, _)| n).join(", ")))?;
            Ok(Self(sum.0 | rule.0))
        })
    }

    /// Whether a fixture has any business in the mine.
    pub fn hangs(self, what: Station) -> bool {
        match what {
            Station::Strings => self.has(Self::LIGHT_BOARD),
            _ => true,
        }
    }
}

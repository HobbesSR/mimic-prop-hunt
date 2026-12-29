//! Rules that are built, tested and asleep. A shift deals none of them, and any of them can be woken
//! for a test, for the simulator (`--wake flares`) or for one match in the browser (`?wake=flares`).
//! Why each went to sleep, and what to look at before waking it for good, is in docs/14.9-dormant.md.
use crate::map::Station;

/// The dormant rules that one match plays by after all.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Awake(pub u32);

impl Awake {
    /// Gas eats the tools on people's suits, and they go to the repair bench. Only a hunter tears a harness otherwise.
    pub const TOOL_WEAR: Self = Self(1);
    /// Excavation's bulbs hang from a board of their own, which gas and claws can break.
    pub const LIGHT_BOARD: Self = Self(2);
    /// Two flares each, and another at the cabinet.
    pub const FLARES: Self = Self(4);
    /// Some lids hold a full can of spray.
    pub const SPARE_CANS: Self = Self(8);
    /// Lids with a cell or a drill in them click, and a hunter in a box can click like one.
    pub const CASE_CALLS: Self = Self(16);
    /// The harness and the drill hang on the tool wall from the start, with one more of each under a lid.
    pub const FULL_WALL: Self = Self(32);
    /// A charged recovery scanner, tags a settled hunter can fake and personal caches.
    pub const SALVAGE: Self = Self(64);
    pub const ALL: Self = Self(127);
    /// The ones that every shift is played with. To bring a rule back for good, put it here.
    pub const PLAYED: Self = Self(0);

    const NAMES: [(&str, Self); 8] = [
        ("tool-wear", Self::TOOL_WEAR), ("light-board", Self::LIGHT_BOARD), ("flares", Self::FLARES), ("spare-cans", Self::SPARE_CANS),
        ("case-calls", Self::CASE_CALLS), ("full-wall", Self::FULL_WALL), ("salvage", Self::SALVAGE), ("all", Self::ALL),
    ];

    pub fn has(self, rule: Self) -> bool {
        self.0 & rule.0 == rule.0
    }

    /// Names joined by commas, as the simulator takes them.
    pub fn named(list: &str) -> Result<Self, String> {
        list.split(',').try_fold(Self(0), |sum, name| {
            let (_, rule) = Self::NAMES.iter().find(|(n, _)| *n == name)
                .ok_or_else(|| format!("no dormant rule called {name}. There are {}", Self::NAMES.map(|(n, _)| n).join(", ")))?;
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

//! Keep the simulator, the written story and the replay on the same rules.
use mimic_core::dormant::Awake;

/// Take one rule selection out of the command line. Keep the switch for printed replay commands.
pub fn take(args: &mut Vec<String>) -> Result<(Awake, Option<String>), String> {
    let mut switches = args.iter().enumerate().filter(|(_, arg)| matches!(arg.as_str(), "--wake" | "--rules"));
    let Some((at, flag)) = switches.next() else { return Ok((Awake::PLAYED, None)); };
    if switches.next().is_some() {
        return Err("choose a single --wake or --rules list".into());
    }
    let names = args.get(at + 1).ok_or_else(|| format!("expected a rule list after {flag}"))?;
    let awake = match (flag.as_str(), names.as_str()) {
        ("--rules", "none") => Awake::default(),
        ("--rules", _) => Awake::named(names)?,
        _ => Awake::named(names)?.with_defaults(),
    };
    let option = format!("{flag} {names}");
    args.drain(at..at + 2);
    Ok((awake, Some(option)))
}

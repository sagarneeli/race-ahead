//! Player names are two listed words and a number, so nobody can write one.

const FIRST: [&str; 40] = [
    "Amber", "Bold", "Brave", "Bright", "Calm", "Clever", "Copper", "Coral", "Crimson", "Daring",
    "Dusty", "Early", "Eager", "Fleet", "Frosty", "Gentle", "Golden", "Happy", "Hazel", "Indigo",
    "Ivory", "Jolly", "Keen", "Lively", "Lucky", "Lunar", "Mellow", "Merry", "Misty", "Nimble",
    "Polar", "Proud", "Quick", "Quiet", "Rapid", "Silver", "Steady", "Sunny", "Swift", "Velvet",
];
const SECOND: [&str; 40] = [
    "Badger", "Bear", "Bison", "Condor", "Crane", "Dolphin", "Eagle", "Falcon", "Ferret", "Finch",
    "Fox", "Gecko", "Gibbon", "Hare", "Hawk", "Heron", "Ibex", "Jackal", "Jaguar", "Kestrel",
    "Kite", "Lemur", "Leopard", "Lynx", "Marten", "Merlin", "Moose", "Newt", "Ocelot", "Osprey",
    "Otter", "Owl", "Panda", "Puffin", "Raven", "Robin", "Seal", "Swallow", "Tiger", "Wolf",
];

/// The name for three numbers, the last below 100.
pub fn name(parts: [u8; 3]) -> Option<String> {
    let [a, b, n] = parts;
    let (first, second) = (FIRST.get(a as usize)?, SECOND.get(b as usize)?);
    (n < 100).then(|| format!("{first} {second} {n}"))
}

#[cfg(test)]
mod tests {
    use super::name;

    #[test]
    fn only_listed_words_make_a_name() {
        assert_eq!(name([38, 15, 42]).as_deref(), Some("Swift Heron 42"));
        for bad in [[40, 0, 0], [0, 40, 0], [0, 0, 100], [255, 255, 255]] {
            assert_eq!(name(bad), None);
        }
    }
}

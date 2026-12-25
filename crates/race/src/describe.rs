//! Turns common words about a track into settings, without a server or AI.

use crate::settings::{Scenery, Settings, Time, Weather};

/// What was understood of a description.
#[derive(Clone, Debug, PartialEq)]
pub struct Reading {
    pub settings: Settings,
    /// Which settings the words chose, in the order of `Settings`. The others
    /// are defaults.
    pub chosen: [bool; 7],
    pub understood: Vec<String>,
    pub left_over: Vec<String>,
}

const USUAL: Settings = Settings {
    scenery: Scenery::Forest,
    weather: Weather::Clear,
    time: Time::Day,
    length: 2,
    hills: 2,
    corners: 2,
    width: 2,
};

const LENGTH: usize = 3;
const HILLS: usize = 4;
const CORNERS: usize = 5;
const WIDTH: usize = 6;

#[derive(Clone, Copy)]
enum Means {
    Place(Scenery),
    Sky(Weather),
    Hour(Time),
    /// One of the four levels, by its place in `Settings`.
    Level(usize, u8),
    /// A corner of any kind. Words such as "tight" beside it say more.
    Corner,
    /// Sweeping corners, or low hills if hills come next.
    Gentle,
    Easy,
    Hard,
    Not,
    Very,
    Slightly,
    Nothing,
}

const WORDS: [(&str, Means); 21] = {
    use Means::*;
    [
        (
            "coast coastal coastline sea seaside ocean beach shore harbor harbour cliffs",
            Place(Scenery::Coast),
        ),
        ("forest forests woods wood woodland pine pines tree trees", Place(Scenery::Forest)),
        (
            "mountain mountains desert alps alpine canyon rocky peak peaks summit",
            Place(Scenery::Mountain),
        ),
        ("clear sunny sun sunshine dry cloudless", Sky(Weather::Clear)),
        ("rain rainy raining wet storm stormy shower showers drizzle", Sky(Weather::Rain)),
        ("fog foggy mist misty haze hazy", Sky(Weather::Fog)),
        ("snow snowy snowing ice icy frozen winter wintry blizzard", Sky(Weather::Snow)),
        ("day daytime daylight noon midday morning afternoon", Hour(Time::Day)),
        ("dusk dawn sunset sunrise evening twilight", Hour(Time::Dusk)),
        ("night nighttime midnight dark moonlit moonlight", Hour(Time::Night)),
        ("short quick brief small", Level(LENGTH, 1)),
        ("long big endless", Level(LENGTH, 3)),
        ("flat level", Level(HILLS, 0)),
        ("hill hills hilly steep climb climbs climbing", Level(HILLS, 3)),
        ("straight straights", Level(CORNERS, 0)),
        ("sweeping flowing fast smooth", Level(CORNERS, 1)),
        ("tight sharp twisty twisting winding curvy technical", Level(CORNERS, 3)),
        ("hairpin hairpins switchback switchbacks", Level(CORNERS, 4)),
        ("narrow", Level(WIDTH, 1)),
        ("wide broad", Level(WIDTH, 3)),
        ("corner corners turn turns bend bends curve curves", Corner),
    ]
};

const HELPERS: [(&str, Means); 7] = {
    use Means::*;
    [
        ("gentle", Gentle),
        ("easy", Easy),
        ("hard difficult challenging", Hard),
        ("not no never without dont isnt few fewer less", Not),
        ("very really extremely super completely totally", Very),
        ("slightly somewhat bit little mildly", Slightly),
        (
            "a an the and or nor but with of in on at to by for from through along near around \
             under over during i im id we want like would love give me my us our please make let \
             it its is be that this some something somewhere any place lots lot many more plenty \
             full too heavy thick light track tracks road roads race racing course circuit lap \
             laps drive driving ride car cars pass weather time kind your you",
            Nothing,
        ),
    ]
};

fn meaning(word: &str) -> Option<Means> {
    let mut lists = WORDS.iter().chain(&HELPERS);
    lists.find(|(list, _)| list.split_whitespace().any(|w| w == word)).map(|(_, m)| *m)
}

pub fn read_description(text: &str) -> Reading {
    let text = text.to_lowercase().replace(['\'', '’'], "");
    let words: Vec<&str> =
        text.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect();
    let mut read =
        Reading { settings: USUAL, chosen: [false; 7], understood: vec![], left_over: vec![] };
    let mut level = [USUAL.length, USUAL.hills, USUAL.corners, USUAL.width];
    let (mut not, mut very, mut slightly) = (false, false, false);
    for (i, word) in words.iter().enumerate() {
        let next = words.get(i + 1).and_then(|w| meaning(w));
        let corners_known = read.chosen[CORNERS];
        let mut set = |which: usize, value: u8| {
            let value = match value {
                v if not && v > 2 => 1,
                _ if not => 3,
                v if very => {
                    if v > 2 {
                        4
                    } else {
                        0
                    }
                }
                v if slightly && v > 2 => v - 1,
                v if slightly && v < 2 => v + 1,
                v => v,
            };
            level[which - LENGTH] = value;
            read.chosen[which] = true;
        };
        match meaning(word) {
            None => {
                read.left_over.push(word.to_string());
                (not, very, slightly) = (false, false, false);
                continue;
            }
            Some(Means::Nothing) => continue,
            Some(Means::Not) => {
                not = true;
                continue;
            }
            Some(Means::Very) => {
                very = true;
                continue;
            }
            Some(Means::Slightly) => {
                slightly = true;
                continue;
            }
            Some(Means::Place(place)) => {
                // "No trees" only rules the forest out.
                read.settings.scenery = match place {
                    Scenery::Forest if not => Scenery::Coast,
                    _ if not => Scenery::Forest,
                    place => place,
                };
                read.chosen[0] = true;
                if !not && word.starts_with("mountain") && !read.chosen[HILLS] {
                    level[HILLS - LENGTH] = 3;
                }
            }
            Some(Means::Sky(sky)) => {
                read.settings.weather = match sky {
                    Weather::Clear if not => Weather::Rain,
                    _ if not => Weather::Clear,
                    sky => sky,
                };
                read.chosen[1] = true;
            }
            Some(Means::Hour(hour)) => {
                read.settings.time = match hour {
                    Time::Day if not => Time::Night,
                    _ if not => Time::Day,
                    hour => hour,
                };
                read.chosen[2] = true;
            }
            // In "long straights", the straights are long and not the track.
            Some(Means::Level(LENGTH, _))
                if matches!(next, Some(Means::Corner | Means::Level(CORNERS, _))) => {}
            Some(Means::Level(which, value)) => set(which, value),
            Some(Means::Corner) if corners_known && !not => {}
            Some(Means::Corner) => set(CORNERS, 3),
            Some(Means::Gentle) if matches!(next, Some(Means::Level(HILLS, 3))) => {
                // The hills that follow become low ones.
                read.understood.push(word.to_string());
                not = true;
                continue;
            }
            Some(Means::Gentle) => set(CORNERS, 1),
            Some(Means::Easy) => {
                set(CORNERS, 1);
                set(WIDTH, 3);
            }
            Some(Means::Hard) => {
                set(CORNERS, 3);
                set(WIDTH, 1);
            }
        }
        read.understood.push(word.to_string());
        // "No rain or fog" rules out both.
        not = not && matches!(words.get(i + 1), Some(&("or" | "nor")));
        (very, slightly) = (false, false);
    }
    let [length, hills, corners, width] = level;
    read.settings = Settings { length, hills, corners, width, ..read.settings };
    read
}

#[cfg(test)]
mod tests {
    use super::*;
    use Scenery::*;
    use Time::*;
    use Weather::*;

    /// Length, hills, corners and width are the last four.
    type Case = (&'static str, Scenery, Weather, Time, [u8; 4]);

    const EXAMPLES: [Case; 40] = [
        ("rainy mountain hairpins at night", Mountain, Rain, Night, [2, 3, 4, 2]),
        ("not too hilly", Forest, Clear, Day, [2, 1, 2, 2]),
        ("a sunny drive along the coast", Coast, Clear, Day, [2, 2, 2, 2]),
        ("snowy forest", Forest, Snow, Day, [2, 2, 2, 2]),
        ("Foggy seaside road at dawn", Coast, Fog, Dusk, [2, 2, 2, 2]),
        ("very long and very wide", Forest, Clear, Day, [4, 2, 2, 4]),
        ("short, flat and narrow", Forest, Clear, Day, [1, 0, 2, 1]),
        ("extremely narrow", Forest, Clear, Day, [2, 2, 2, 0]),
        ("twisty woods in the rain", Forest, Rain, Day, [2, 2, 3, 2]),
        ("a fast circuit with long straights", Forest, Clear, Day, [2, 2, 0, 2]),
        ("gentle hills by the sea", Coast, Clear, Day, [2, 1, 2, 2]),
        ("gentle curves", Forest, Clear, Day, [2, 2, 1, 2]),
        ("tight corners, wide road", Forest, Clear, Day, [2, 2, 3, 3]),
        ("no rain please", Forest, Clear, Day, [2, 2, 2, 2]),
        ("mountains without snow", Mountain, Clear, Day, [2, 3, 2, 2]),
        ("flat mountain pass", Mountain, Clear, Day, [2, 0, 2, 2]),
        ("desert at sunset", Mountain, Clear, Dusk, [2, 2, 2, 2]),
        ("I want a stormy night by the ocean", Coast, Rain, Night, [2, 2, 2, 2]),
        ("misty pine forest at dusk", Forest, Fog, Dusk, [2, 2, 2, 2]),
        ("icy switchbacks", Forest, Snow, Day, [2, 2, 4, 2]),
        ("a really hilly winter race", Forest, Snow, Day, [2, 4, 2, 2]),
        ("slightly hilly", Forest, Clear, Day, [2, 2, 2, 2]),
        ("steep climbs in the alps", Mountain, Clear, Day, [2, 3, 2, 2]),
        ("not dark", Forest, Clear, Day, [2, 2, 2, 2]),
        ("not narrow", Forest, Clear, Day, [2, 2, 2, 3]),
        ("a quick lap in the evening", Forest, Clear, Dusk, [1, 2, 2, 2]),
        ("few corners", Forest, Clear, Day, [2, 2, 1, 2]),
        ("lots of sharp bends", Forest, Clear, Day, [2, 2, 3, 2]),
        ("beach at noon", Coast, Clear, Day, [2, 2, 2, 2]),
        ("heavy rain and thick fog", Forest, Fog, Day, [2, 2, 2, 2]),
        ("no rain or fog", Forest, Clear, Day, [2, 2, 2, 2]),
        ("easy", Forest, Clear, Day, [2, 2, 1, 3]),
        ("something hard", Forest, Clear, Day, [2, 2, 3, 1]),
        ("very short", Forest, Clear, Day, [0, 2, 2, 2]),
        ("harbour, moonlit, wet", Coast, Rain, Night, [2, 2, 2, 2]),
        ("rocky canyon with winding narrow roads", Mountain, Clear, Day, [2, 2, 3, 1]),
        ("don't make it hilly", Forest, Clear, Day, [2, 1, 2, 2]),
        ("sweeping turns", Forest, Clear, Day, [2, 2, 1, 2]),
        ("completely flat", Forest, Clear, Day, [2, 0, 2, 2]),
        ("SNOW!!! MOUNTAIN!!! MIDNIGHT!!!", Mountain, Snow, Night, [2, 3, 2, 2]),
    ];

    #[test]
    fn common_words_need_no_ai() {
        for (text, scenery, weather, time, [length, hills, corners, width]) in EXAMPLES {
            let read = read_description(text);
            let want = Settings { scenery, weather, time, length, hills, corners, width };
            assert_eq!(read.settings, want, "{text}");
            assert!(read.left_over.is_empty(), "{text}: {:?}", read.left_over);
            assert!(!read.understood.is_empty(), "{text}");
        }
    }

    #[test]
    fn unknown_words_are_left_over() {
        let read = read_description("A spooky snowy track for my grandmother");
        assert_eq!(read.left_over, ["spooky", "grandmother"]);
        assert_eq!(read.understood, ["snowy"]);
        assert_eq!(read.chosen, [false, true, false, false, false, false, false]);
        assert_eq!(read_description("").settings, USUAL);
        read_description(&"🏎 é \u{0} not ".repeat(500));
    }
}

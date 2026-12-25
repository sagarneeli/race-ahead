//! Laps by computer drivers, so that a new board is not empty. They are marked,
//! and the page says what they are.

use race::rival::{Driver, Skill};
use race::{build, replay, CarKind, Lap, Mode, Phase, TrackCode, World, BUILT_IN, ENGINE_VERSION};
use sqlx::PgPool;

const DRIVERS: [(CarKind, f64, [i16; 3]); 3] = [
    (CarKind::Swift, 0.2, [26, 24, 1]),
    (CarKind::Heavy, 0.5, [36, 1, 2]),
    (CarKind::Loose, 0.8, [34, 7, 3]),
];

fn drive(code: TrackCode, car: CarKind, skill: f64) -> Lap {
    let track = build(&code);
    let mut driver = Driver::new(&track, car, Skill::even(skill), 0);
    let mut world = World::new(track, car, Mode::Trial, 0);
    let mut inputs = vec![];
    while world.phase() != Phase::Finished {
        let input = driver.input(world.cars(), 0);
        inputs.push(input);
        world.step(input);
    }
    Lap { version: ENGINE_VERSION, code, car, inputs }
}

/// Adds the sample laps once, or takes them away.
pub async fn samples(pool: &PgPool, wanted: bool, now: i64) -> Result<(), sqlx::Error> {
    if !wanted {
        sqlx::query("DELETE FROM laps WHERE sample").execute(pool).await?;
        return Ok(());
    }
    for (_, code) in BUILT_IN {
        for (i, (car, skill, name)) in DRIVERS.into_iter().enumerate() {
            let lap = drive(code, car, skill);
            let Ok(time) = replay(&lap) else { continue };
            // Real players are 32-byte hashes, so one byte can never be one of them.
            sqlx::query(
                "INSERT INTO laps (track, version, custom, sample, player, name, car, ms, sectors, inputs, at)
                 VALUES ($1, $2, false, true, $3, $4, $5, $6, $7, $8, $9)
                 ON CONFLICT (track, version, player) DO NOTHING",
            )
            .bind(code.to_text())
            .bind(ENGINE_VERSION as i16)
            .bind(vec![i as u8])
            .bind(name.to_vec())
            .bind(car as i16)
            .bind(time.ms as i32)
            .bind(time.sectors.map(|s| s as i32).to_vec())
            .bind(lap.encode())
            .bind(now)
            .execute(pool)
            .await?;
        }
    }
    Ok(())
}

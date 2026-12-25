-- One row for each player on each track: their best lap.
CREATE TABLE laps (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    track text NOT NULL,
    version smallint NOT NULL,
    -- Days since 1970 for a daily track.
    day integer,
    custom boolean NOT NULL,
    -- Driven by the computer, so that a new board is not empty.
    sample boolean NOT NULL DEFAULT false,
    -- A hash of the player's key. The key itself is never stored.
    player bytea NOT NULL,
    -- Word numbers, so that only listed words can appear.
    name smallint[] NOT NULL,
    car smallint NOT NULL,
    ms integer NOT NULL,
    sectors integer[] NOT NULL,
    inputs bytea NOT NULL,
    -- Seconds since 1970.
    at bigint NOT NULL,
    UNIQUE (track, version, player)
);

CREATE INDEX laps_by_time ON laps (track, version, ms, at, id);
CREATE INDEX laps_by_player ON laps (player);

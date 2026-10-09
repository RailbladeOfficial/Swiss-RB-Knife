/* =============================================================================
   DB: the SQLite connection, schema versioning and snapshotting
   -----------------------------------------------------------------------------
   One database file, `game-stats/game-stats.db`, in the Game Stats folder with
   the rest of that tool. It is named for its tool because Game Stats is what it
   holds; see DB_FILE. One file means one connection, one transaction boundary,
   and one thing to back up.

   WHAT LIVES HERE, AND WHY IT IS ONLY GAME STATS.

   Kanban and Time Tracker were moved into this database and then moved back
   out. That was the right correction. Both are read whole, drawn whole and
   written whole; neither has a question you would ask in SQL. What they lost by
   being here was the two things that actually protected them: a file you can
   open and repair by hand, and a snapshot of the previous state taken on every
   single save rather than once an hour.

   Game Stats stays, and it is the one that earns it. A round is a record and a
   score inside that round is a record, which for one modest history is already
   about 1,900 rounds and 5,800 scores. Every question the Stats and Compare
   page wants to ask ("what does each player average in round seven", "who
   recovers from behind") is a join across those. Held as files, each of those
   is a full walk of every game in code; held as rows, each is one query.

   BUDGET stays JSON as well, and separately: it is the one tool that encrypts,
   and an encrypted database means SQLCipher, which means an OpenSSL build chain
   on every machine that compiles this app. Its data is bounded by months rather
   than growing forever, so it does not need what SQLite offers.

   NO JSON BLOBS. Every field is a column and every list is a table. That is a
   deliberate reversal: the first cut of this schema kept the awkward parts
   (a game's rounds and scores) as JSON inside a `payload` column, on the
   reasoning that it avoided a schema change every time a field was added.

   It was the wrong trade. It bought convenience for whoever edits the schema
   and charged it to whoever wants to look at their own data, which is the whole
   other half of why a database is worth having. A game row that does not show
   you the scores is not a record of anything.

   The cost is real and is paid deliberately: adding a field means a migration
   step here. `migrate` exists to make that ordinary rather than frightening.
============================================================================= */

use std::sync::Mutex;

use rusqlite::Connection;
use tauri::{AppHandle, Manager};

use crate::get_data_path;

/// The database, in the Game Stats folder with the rest of that tool.
///
/// Named for its tool rather than for the app. It held three tools for about
/// a day, and "tools.db" was a fair name for that and a misleading one for
/// what it is, which is the Game Stats history.
pub const DB_FILE: &str = "game-stats/game-stats.db";

/// Bumped when the schema changes. `migrate` walks from whatever the file says
/// to this, one step at a time, so a version can never be skipped.
pub const SCHEMA_VERSION: i32 = 5;

/// The one connection, opened on first use and held for the life of the app.
///
/// A Mutex rather than a pool because every caller here is a Tauri command
/// answering one user action: there is no concurrency to pool for, and one
/// connection is what makes a transaction mean something.
#[derive(Default)]
pub struct Db(pub Mutex<Option<Connection>>);

/// Runs `f` with the open connection, opening and migrating it if this is the
/// first call.
pub fn with_db<T>(app: &AppHandle, f: impl FnOnce(&Connection) -> rusqlite::Result<T>) -> Result<T, String> {
    let state = app
        .try_state::<Db>()
        .ok_or_else(|| "The database state is missing.".to_string())?;
    let mut guard = state
        .0
        .lock()
        .map_err(|_| "The database lock is poisoned.".to_string())?;

    if guard.is_none() {
        let path = get_data_path(app, DB_FILE);
        let conn = Connection::open(&path)
            .map_err(|e| format!("Could not open the database: {e}"))?;
        configure(&conn).map_err(|e| format!("Could not configure the database: {e}"))?;

        /* THE WHOLE-FOLDER FREEZE, for the one set of records that never goes
           near a file the app writes itself. Game Stats keeps its games, rounds
           and scores in here, so a folder written by a newer build would
           otherwise stay fully writable through the one path the freeze at
           atomic_write cannot see.

           query_only rather than a check in each statement: it refuses at the
           engine, which covers every write in this file today and every one
           added after it, transactions included. There is no list to keep in
           step with.

           The migration is SKIPPED rather than run first. Its steps are exactly
           the kind of change that must not be made to a folder from a newer
           build: creating tables it may already have in another shape, and
           moving user_version. Reads are untouched, which is the point of a
           read-only session. */
        if crate::data_is_frozen() {
            conn.pragma_update(None, "query_only", "ON")
                .map_err(|e| format!("Could not open the database read-only: {e}"))?;
        } else {
            migrate(&conn).map_err(|e| format!("Could not prepare the database: {e}"))?;
        }
        *guard = Some(conn);
    }

    let conn = guard.as_ref().expect("just opened");
    f(conn).map_err(|e| {
        /* A write refused by query_only comes back as "attempt to write a
           readonly database", which is true and tells the user nothing they can
           act on. Swapped for the app's own sentence, and ONLY that one: an
           error with any other text is a real database problem and keeps its
           own words, frozen folder or not. */
        let text = e.to_string();
        if text.contains("readonly database") {
            if let Err(refusal) = crate::deny_if_frozen() {
                return refusal;
            }
        }
        text
    })
}

fn configure(conn: &Connection) -> rusqlite::Result<()> {
    // WAL: a reader never blocks a writer, and a crash mid-write rolls back to
    // the last good state rather than leaving a torn file. This is most of why
    // a database is safer than the whole-file rewrite it replaces.
    conn.pragma_update(None, "journal_mode", "WAL")?;
    // NORMAL rather than FULL: with WAL this still survives an application
    // crash, and only risks the last transaction on a power cut. FULL fsyncs on
    // every commit, which for a tool saving on a 400 ms debounce is a stutter
    // in exchange for a guarantee the JSON files never offered either.
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    // Referential integrity is not on by default in SQLite, which surprises
    // everyone once. Cards belong to boards; a card whose board is gone should
    // go with it rather than linger as an orphan nothing renders.
    conn.pragma_update(None, "foreign_keys", "ON")?;

    Ok(())
}

fn migrate(conn: &Connection) -> rusqlite::Result<()> {
    let current: i32 = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;

    /* THE ONE-WAY STEPS ARE GATED ON THE VERSION. THE SCHEMA IS NOT.
       -----------------------------------------------------------------------
       This used to return here the moment the version matched, which made a
       missing table permanent. That is not hypothetical: v5 added gs_meta, and
       a database that reached version 5 without it could never get it, because
       the only statement that creates it sat behind this check. Every read of
       that table then failed, and Game Stats loaded empty while all 175 games
       sat there untouched.

       A version number records which ONE-WAY steps have run. It is not a
       promise about what the file contains, and treating it as one puts a
       database one interrupted upgrade away from being permanently wrong.
       Every statement in SCHEMA is IF NOT EXISTS, so running it on every open
       costs microseconds and cannot get stuck. */

    /* WHAT A STEP MAY DROP. Only a table whose contents are not the only copy
       of anything. Once Game Stats has migrated, its tables ARE the only copy:
       game-stats.json is left on disk but stops being written to, so dropping
       gs_* throws away every game logged since. That is why the v3 step below
       leaves them alone and the schema is created with IF NOT EXISTS.

       v1 is the exception, and deliberately. It kept `payload` JSON columns and
       two `meta` tables holding one blob each; there is no read path left for
       that shape, so those tables go and the tool re-reads the JSON file, which
       is the same path a fresh install takes. v1 existed for one afternoon in
       development, so what that can cost is one afternoon of edits. */
    if current < 2 {
        conn.execute_batch(
            "DROP TABLE IF EXISTS kb_card;
             DROP TABLE IF EXISTS kb_board;
             DROP TABLE IF EXISTS kb_meta;
             DROP TABLE IF EXISTS tt_entry;
             DROP TABLE IF EXISTS gs_game;
             DROP TABLE IF EXISTS gs_meta;",
        )?;
    }

    /* Kanban and Time Tracker went back to JSON files. Their tables hold
       nothing that is not already in those files, so they go.

       Keyed on 4 rather than 3 because one database in development reached
       version 3 with these tables still in it. A version number exists exactly
       so that can be fixed by counting up rather than by guessing what a file
       contains. Children before parents, or the foreign keys refuse. */
    if current < 4 {
        conn.execute_batch(
            "DROP TABLE IF EXISTS kb_attachment;
             DROP TABLE IF EXISTS kb_comment;
             DROP TABLE IF EXISTS kb_subtask;
             DROP TABLE IF EXISTS kb_card_tag;
             DROP TABLE IF EXISTS kb_card;
             DROP TABLE IF EXISTS kb_tag;
             DROP TABLE IF EXISTS kb_tag_category;
             DROP TABLE IF EXISTS kb_column;
             DROP TABLE IF EXISTS kb_board_section_order;
             DROP TABLE IF EXISTS kb_board_override;
             DROP TABLE IF EXISTS kb_board;
             DROP TABLE IF EXISTS kb_meta;
             DROP TABLE IF EXISTS tt_entry;",
        )?;
    }

    // Every statement is IF NOT EXISTS, so this both builds a new database and
    // fills in whatever an older one is missing, without touching what it has.
    conn.execute_batch(SCHEMA)?;

    /* v5 adds gs_meta, which is where "has game-stats.json already been taken
       in" is now recorded. It runs after SCHEMA because it writes to a table
       SCHEMA has just created.

       A database that already holds games was migrated before this flag
       existed, so the flag is set for it here. Without that, emptying the tool
       would put the old file's games back the next time it loaded, which is the
       bug this table exists to stop. */
    if current < 5 {
        let games: i64 = conn.query_row("SELECT count(*) FROM gs_game", [], |r| r.get(0))?;
        if games > 0 {
            conn.execute(
                "INSERT OR REPLACE INTO gs_meta (key, value) VALUES ('json_migrated', '1')",
                [],
            )?;
        }
    }

    if current < SCHEMA_VERSION {
        conn.pragma_update(None, "user_version", SCHEMA_VERSION)?;
    }
    Ok(())
}

/* -----------------------------------------------------------------------------
   SCHEMA
----------------------------------------------------------------------------- */

const SCHEMA: &str = r#"
-- One row per remembered fact about the store itself, not about any game.
-- Currently one: whether game-stats.json has already been taken in.
--
-- It exists because "have I migrated" used to be answered by asking whether
-- gs_game was empty, and an empty table is not the same statement: deleting
-- every game, or importing an export that holds none, made the old file look
-- like something still waiting to be read.
CREATE TABLE IF NOT EXISTS gs_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS gs_profile (
  id     TEXT PRIMARY KEY,
  name   TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active'
);

-- A table is one exact group of players at one game type. Its key is derived
-- from those two things rather than invented, so the same three people playing
-- the same game always land at the same table.
CREATE TABLE IF NOT EXISTS gs_table (
  key       TEXT PRIMARY KEY,
  game_type TEXT NOT NULL DEFAULT '',
  name      TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS gs_table_player (
  table_key TEXT NOT NULL REFERENCES gs_table(key) ON DELETE CASCADE,
  position  INTEGER NOT NULL,
  player_id TEXT NOT NULL,
  PRIMARY KEY (table_key, position)
);

CREATE TABLE IF NOT EXISTS gs_game (
  id           TEXT PRIMARY KEY,
  table_key    TEXT NOT NULL DEFAULT '',
  game_type    TEXT NOT NULL DEFAULT '',
  -- Counts within its TABLE, not globally, and is never reissued. See the note
  -- on GameInstance.gameNumber.
  number       INTEGER NOT NULL DEFAULT 0,
  played_at    TEXT NOT NULL DEFAULT '',
  tie_accepted INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT '',
  updated_at   TEXT NOT NULL DEFAULT ''
);
-- Games are read per table, in play order, which is what `number` is.
CREATE INDEX IF NOT EXISTS gs_game_table ON gs_game(table_key, number);
CREATE INDEX IF NOT EXISTS gs_game_played ON gs_game(played_at);

-- Entry order, which drives column order in the scoring grid.
CREATE TABLE IF NOT EXISTS gs_game_player (
  game_id   TEXT NOT NULL REFERENCES gs_game(id) ON DELETE CASCADE,
  position  INTEGER NOT NULL,
  player_id TEXT NOT NULL,
  PRIMARY KEY (game_id, position)
);
CREATE INDEX IF NOT EXISTS gs_game_player_player ON gs_game_player(player_id);

CREATE TABLE IF NOT EXISTS gs_round (
  id          TEXT PRIMARY KEY,
  game_id     TEXT NOT NULL REFERENCES gs_game(id) ON DELETE CASCADE,
  round_index INTEGER NOT NULL DEFAULT 0,
  is_overtime INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS gs_round_game ON gs_round(game_id, round_index);

-- One row per player per round. `score` is NULL until it has been entered,
-- which is a different thing from a score of zero and has to stay that way:
-- a blank cell in the grid and a zero are not the same result.
--
-- Participation is what having a row MEANS. Rounds 3 to 13 have a row for every
-- player; an overtime round only has rows for the players who were tied, which
-- is exactly what participantIds used to say.
CREATE TABLE IF NOT EXISTS gs_round_score (
  round_id  TEXT NOT NULL REFERENCES gs_round(id) ON DELETE CASCADE,
  position  INTEGER NOT NULL,
  player_id TEXT NOT NULL,
  score     INTEGER,
  PRIMARY KEY (round_id, position)
);
CREATE INDEX IF NOT EXISTS gs_round_score_player ON gs_round_score(player_id);
"#;

/* -----------------------------------------------------------------------------
   SNAPSHOTS
   -----------------------------------------------------------------------------
   The database gets the same hourly history the JSON files had, and gets it a
   different way, because the old way would undo the reason for moving.

   THE JSON FILES were copied into a bucket on EVERY save. That was affordable
   when a save was already rewriting the whole file: the copy was the same size
   as the write. A database write is a few pages, so copying the whole database
   beside it would make every keystroke cost the entire dataset again, which is
   precisely the amplification the move was meant to remove.

   SO THE DATABASE IS SNAPSHOTTED ONCE PER BUCKET, on the first write of each
   hour. What that trades is real and worth stating: if the live database were
   destroyed you could lose up to an hour rather than a single edit. What buys
   that back is that a database is far harder to destroy than a whole-file
   rewrite. WAL means a crash rolls back to the last commit rather than leaving
   a half-written file, which is the exact failure the JSON snapshots existed to
   recover from.

   RESTORING NAMES ITS TOOL even though Game Stats is currently the only one
   in here. The snapshot is attached as a second database and only the
   asked-for tool's tables are copied across, inside one transaction, so a
   second tool arriving later does not make this the thing that has to change.
----------------------------------------------------------------------------- */

/// What a tool's tables are called, so a restore can name them without the
/// front end being able to name anything else.
fn tables_for(tool_id: &str) -> Result<&'static [&'static str], String> {
    match tool_id {
        /* PARENTS FIRST. A restore inserts in this order and empties in the
           reverse, so a child table is always emptied before its parent and
           filled after it. Getting that backwards trips the foreign keys, which
           is the point of having them. */
        "game-stats" => Ok(&[
            "gs_profile",
            "gs_table",
            "gs_table_player",
            "gs_game",
            "gs_game_player",
            "gs_round",
            "gs_round_score",
        ]),
        _ => Err(format!("'{tool_id}' does not keep records in the database.")),
    }
}

fn backups_root(app: &AppHandle) -> Option<std::path::PathBuf> {
    // game-stats/backups, the same folder that tool's JSON snapshots use, so
    // one tool has one history in one place. Pruned to the same bucket count,
    // by snapshot_if_due, through the same helper lib.rs uses.
    Some(crate::backups_root(app, crate::tool_dir_of(DB_FILE)))
}

/// The bucket name for right now, in the same format and the same hourly
/// windows lib.rs uses for the JSON snapshots, so both kinds sit side by side
/// in one folder and read as one history.
fn current_bucket() -> String {
    use chrono::{Local, TimeZone};
    let secs = (Local::now().timestamp() / 3600) * 3600;
    Local
        .timestamp_opt(secs, 0)
        .single()
        .map(|dt| dt.format(crate::BACKUP_FOLDER_FORMAT).to_string())
        .unwrap_or_else(|| "0000-00-00_00-00-00".to_string())
}

/// Takes a snapshot if this hour has not had one yet.
///
/// Called on the way INTO a write rather than after it, so what is captured is
/// the state before the change, matching what the JSON snapshots always did:
/// the thing you want back is what you had before you broke it.
pub fn snapshot_if_due(app: &AppHandle) {
    let root = match backups_root(app) {
        Some(r) => r,
        None => return,
    };
    let dir = root.join(current_bucket());
    let dest = dir.join("game-stats.db.bak");
    if dest.exists() {
        return; // this hour is already captured
    }
    // Nothing to capture before the database exists.
    if !get_data_path(app, DB_FILE).exists() {
        return;
    }
    if std::fs::create_dir_all(&dir).is_err() {
        return;
    }
    // Best effort. A snapshot that cannot be taken must not fail the save it
    // was riding along with; the alternative is an app that stops accepting
    // edits because its backup folder is read-only.
    let _ = snapshot_to(app, &dest);
    /* Capped at the same bucket count as every other tool, and for a stronger
       reason: a bucket here holds a whole copy of the database, so an uncapped
       folder grows by the entire dataset for every hour the tool is used. */
    crate::prune_buckets(&root, crate::BACKUP_KEEP_COUNT);
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbBackup {
    /// The bucket folder's name: a local timestamp in lib.rs's format.
    name: String,
    bytes: u64,
}

/// Every snapshot of the database, newest first.
#[tauri::command]
pub fn list_db_backups(app: AppHandle) -> Result<Vec<DbBackup>, String> {
    let root = match backups_root(&app) {
        Some(r) => r,
        None => return Ok(vec![]),
    };
    let entries = match std::fs::read_dir(&root) {
        Ok(e) => e,
        // No backups folder yet is a new install, not an error.
        Err(_) => return Ok(vec![]),
    };
    let mut out: Vec<DbBackup> = entries
        .filter_map(|e| e.ok())
        .filter(|e| e.path().is_dir())
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            if !crate::valid_bucket_name(&name) {
                return None;
            }
            let meta = std::fs::metadata(e.path().join("game-stats.db.bak")).ok()?;
            Some(DbBackup { name, bytes: meta.len() })
        })
        .collect();
    // The format sorts correctly as plain strings, so a reversed string sort is
    // a true newest-first with no date parsing.
    out.sort_by(|a, b| b.name.cmp(&a.name));
    Ok(out)
}

/// The column names of one table, in declaration order, from either the live
/// database or an attached snapshot.
///
/// An empty list means the table is not in that schema at all, which for a
/// snapshot taken before the table existed is a fact rather than a fault.
fn columns_of(conn: &Connection, schema: &str, table: &str) -> rusqlite::Result<Vec<String>> {
    let mut stmt = conn.prepare(&format!("PRAGMA {schema}.table_info({table})"))?;
    let names = stmt.query_map([], |row| row.get::<_, String>(1))?;
    names.collect()
}

/// Puts one tool's records back from a snapshot, and touches no other tool.
///
/// The snapshot is ATTACHED rather than copied over the live file. Copying
/// would mean closing the connection, replacing the file and reopening, and
/// would restore every tool at once; attaching lets this replace three tables
/// and leave the rest of the database alone.
///
/// COLUMNS ARE NAMED, NOT COUNTED. This used to be `INSERT INTO main.t SELECT *
/// FROM snap.t`, which pairs columns by position: a snapshot taken before a
/// column was added either fails outright or, if the counts happen to match,
/// files each value under the wrong heading. Copying the columns the two
/// schemas share means an older snapshot restores what it holds and anything
/// added since takes its default.
///
/// A snapshot is taken first, so restoring the wrong one is undone by restoring
/// the newest, exactly as it was with the JSON files.
#[tauri::command]
pub fn restore_db_backup(app: AppHandle, tool_id: String, name: String) -> Result<(), String> {
    crate::deny_if_frozen()?;
    if !crate::valid_bucket_name(&name) {
        return Err("That snapshot name is not one of ours.".to_string());
    }
    let tables = tables_for(&tool_id)?;
    let root = backups_root(&app).ok_or_else(|| "No backups folder.".to_string())?;
    let src = root.join(&name).join("game-stats.db.bak");
    if !src.is_file() {
        return Err("That snapshot does not hold a database.".to_string());
    }

    /* A snapshot from a NEWER schema is refused rather than half-understood.
       Older is fine and is what the column matching below is for; newer means
       the file knows something this build does not, and the honest answer is to
       say so instead of copying across the columns that happen to line up. */
    let snap_version: i32 = Connection::open_with_flags(
        &src,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
    )
    .and_then(|c| c.pragma_query_value(None, "user_version", |r| r.get(0)))
    .map_err(|e| format!("Could not read that snapshot: {e}"))?;
    if snap_version > SCHEMA_VERSION {
        return Err("That snapshot was taken by a newer version of the app.".to_string());
    }

    // The state being replaced, captured before it is replaced.
    snapshot_if_due(&app);

    /* The inner Result is the one this can REFUSE with, in a sentence worth
       showing. The outer one is whatever SQLite had to say. Returning the
       refusal as a value rather than as an error leaves the transaction
       uncommitted, which rolls it back, and keeps the wording ours. */
    with_db(&app, |conn| {
        conn.execute("ATTACH DATABASE ?1 AS snap", [src.to_string_lossy().to_string()])?;
        let result = (|| -> rusqlite::Result<Result<(), String>> {
            let tx = conn.unchecked_transaction()?;
            // Emptied in reverse, so a child table goes before its parent.
            for table in tables.iter().rev() {
                tx.execute(&format!("DELETE FROM main.{table}"), [])?;
            }
            for table in tables.iter() {
                let snap_cols = columns_of(&tx, "snap", table)?;
                // Not in the snapshot at all: that table held nothing when this
                // was taken, and nothing is what it has just been left with.
                if snap_cols.is_empty() {
                    continue;
                }
                let shared: Vec<String> = columns_of(&tx, "main", table)?
                    .into_iter()
                    .filter(|c| snap_cols.contains(c))
                    .collect();
                if shared.is_empty() {
                    return Ok(Err(format!(
                        "That snapshot's '{table}' shares no column with this \
                         version's, so there is no safe way to put it back."
                    )));
                }
                let cols = shared.join(", ");
                tx.execute(
                    &format!("INSERT INTO main.{table} ({cols}) SELECT {cols} FROM snap.{table}"),
                    [],
                )?;
            }
            tx.commit()?;
            Ok(Ok(()))
        })();
        // Detached whether or not the copy worked, or the next restore in this
        // session finds the name already taken.
        let _ = conn.execute("DETACH DATABASE snap", []);
        result
    })?
}

/* -----------------------------------------------------------------------------
   SNAPSHOTS
----------------------------------------------------------------------------- */

/// Writes a consistent copy of the database into `dest`.
///
/// `VACUUM INTO` rather than copying the file: with WAL on, the .db on disk is
/// only half the story until a checkpoint runs, so a plain file copy can catch
/// a database mid-transaction and produce a snapshot that will not open. This
/// asks SQLite for a complete, compacted copy and gets a file that is valid by
/// construction.
pub fn snapshot_to(app: &AppHandle, dest: &std::path::Path) -> Result<(), String> {
    // VACUUM INTO refuses to overwrite, so the stale one goes first.
    if dest.exists() {
        std::fs::remove_file(dest).map_err(|e| format!("Could not replace the snapshot: {e}"))?;
    }
    with_db(app, |conn| {
        conn.execute("VACUUM INTO ?1", [dest.to_string_lossy().to_string()])?;
        Ok(())
    })
}

/// Fills a fresh Game Stats database the way the app would leave one: two
/// players, one game, two rounds, one score entered and one still blank.
#[cfg(test)]
fn fill_sample(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "INSERT INTO gs_profile (id, name, status) VALUES ('p1', 'Ana', 'active'), ('p2', 'Ben', 'retired');
         INSERT INTO gs_table (key, game_type, name) VALUES ('t1', 'five-crowns', 'Friday');
         INSERT INTO gs_table_player (table_key, position, player_id) VALUES ('t1', 0, 'p1'), ('t1', 1, 'p2');
         INSERT INTO gs_game (id, table_key, game_type, number, played_at, tie_accepted, created_at, updated_at)
           VALUES ('g1', 't1', 'five-crowns', 1, '2026-09-01', 0, '2026-09-01T10:00:00Z', '2026-09-01T11:00:00Z');
         INSERT INTO gs_game_player (game_id, position, player_id) VALUES ('g1', 0, 'p1'), ('g1', 1, 'p2');
         INSERT INTO gs_round (id, game_id, round_index, is_overtime) VALUES ('r1', 'g1', 0, 0), ('r2', 'g1', 1, 0);
         INSERT INTO gs_round_score (round_id, position, player_id, score)
           VALUES ('r1', 0, 'p1', 12), ('r1', 1, 'p2', 0), ('r2', 0, 'p1', NULL), ('r2', 1, 'p2', 7);",
    )
}

#[cfg(test)]
mod tests {
    /* The database had no tests of its own, so a rusqlite upgrade (0.32 to
       0.40, which also moves the bundled SQLite) had nothing to fail. These
       cover the two things an upgrade can break: building the schema, and
       opening a file the previous version wrote. */
    use super::*;

    fn temp_db(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "srbk-db-test-{}-{}-{}",
            tag,
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir.join("swiss-rb-knife.db")
    }

    fn scores(conn: &Connection) -> Vec<(String, i64, Option<i64>)> {
        let mut stmt = conn
            .prepare("SELECT round_id, position, score FROM gs_round_score ORDER BY round_id, position")
            .unwrap();
        stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .map(|r| r.unwrap())
            .collect()
    }

    fn expected_scores() -> Vec<(String, i64, Option<i64>)> {
        vec![
            ("r1".into(), 0, Some(12)),
            ("r1".into(), 1, Some(0)),
            // Blank, not zero: the two mean different things in the grid.
            ("r2".into(), 0, None),
            ("r2".into(), 1, Some(7)),
        ]
    }

    #[test]
    fn a_fresh_database_gets_the_whole_schema_and_survives_reopening() {
        let path = temp_db("fresh");
        {
            let conn = Connection::open(&path).unwrap();
            configure(&conn).unwrap();
            migrate(&conn).unwrap();
            fill_sample(&conn).unwrap();
        }
        // Migrating an up-to-date file again changes nothing and loses nothing.
        let conn = Connection::open(&path).unwrap();
        configure(&conn).unwrap();
        migrate(&conn).unwrap();
        let version: i32 = conn.pragma_query_value(None, "user_version", |r| r.get(0)).unwrap();
        assert_eq!(version, SCHEMA_VERSION);
        assert_eq!(scores(&conn), expected_scores());
    }

    #[test]
    fn a_database_written_by_rusqlite_0_32_opens_with_every_record() {
        // A copy, never the fixture itself: opening runs the migration and
        // switches the file to WAL.
        let path = temp_db("old");
        std::fs::copy(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("test-fixtures/game-stats-made-by-rusqlite-0.32.sqlite"),
            &path,
        )
        .unwrap();

        let conn = Connection::open(&path).unwrap();
        configure(&conn).unwrap();
        migrate(&conn).unwrap();

        let profiles: i64 = conn.query_row("SELECT COUNT(*) FROM gs_profile", [], |r| r.get(0)).unwrap();
        assert_eq!(profiles, 2);
        let retired: String = conn
            .query_row("SELECT status FROM gs_profile WHERE id = 'p2'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(retired, "retired");
        assert_eq!(scores(&conn), expected_scores());

        // Still editable, and the foreign keys still cascade: deleting the game
        // takes its rounds and scores with it.
        conn.execute("UPDATE gs_round_score SET score = 3 WHERE round_id = 'r2' AND position = 0", [])
            .unwrap();
        conn.execute("DELETE FROM gs_game WHERE id = 'g1'", []).unwrap();
        let left: i64 = conn.query_row("SELECT COUNT(*) FROM gs_round_score", [], |r| r.get(0)).unwrap();
        assert_eq!(left, 0, "deleting a game left its scores behind");
    }
}

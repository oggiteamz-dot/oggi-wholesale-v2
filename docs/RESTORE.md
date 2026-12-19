# Getting the database back

Written and tried on 19 December 2026 (Wholesale V3 · C0, Desk #997).

## What exists

- **Supabase makes a backup every day at about 01:52 UTC (03:52 Beirut)** and keeps 8 days. Checked on 19 December: 12 to 19 December are all there, all "completed". The page: Supabase → oggi-wholesale → Database → Backups.
- The backup holds the whole project: the wholesale app, the Desk, Estalon, Lead Pool and Orca together. It does not hold the pictures and voice notes themselves (Storage).

## What was proven

A full copy of `wholesale_v2` was taken from the live database and rebuilt in an empty Postgres:

| | Live | Rebuilt |
|---|---|---|
| Tables | 129 | 129 |
| Rows | 40,785 | 40,785 |
| Orders, total money | 284,628.13 | 284,628.13 |
| Order lines, total money | 284,628.13 | 284,628.13 |
| Pieces in stock | 182,830 | 182,830 |
| Keys, rules, indexes, links, triggers, policies | all | all, no error |

Left out: 15 links that point at V1's old tables, the Desk and other schemas, because those were not in the copy.

## What was NOT done, and why

**The daily backup itself was not restored.** The two buttons on Supabase's page were looked at and not used:

1. **Scheduled backups → Restore** writes over the live project. It would take the Desk, Estalon and the store back to last night for everybody.
2. **Restore to new project** makes a second live copy of everything, and its timed jobs start by themselves the moment it is ready. Supabase says they cannot be paused. Ours send WhatsApp messages to clients every minute (`desk-wa-send`, `leadpool-whatsapp-dispatch`) and the copy can read the same keys, so a client could get last night's messages a second time. It is also a paid project while it exists.

To try button 2 safely: first make the sending jobs stop in any copy (a check on the project's own address at the top of `desk.wa_tick()`, `desk.dispatch_sweep()`, the `aistudio` sweeps, `orca-stock-sync` and the Lead Pool jobs), wait for the next night's backup, then restore that one, compare with the table above, and delete the copy.

## If something is lost

**A few rows, or one table** (somebody deleted products): do not restore the project. Take the rows from a copy and put only those back.

**The whole wholesale schema is broken, the rest is fine:** rebuild it from the newest copy:
1. `supabase/live/schema_*.sql` and `supabase/live/functions_*.sql` make the shape, in the order written at the top of the schema file.
2. Load the rows with `set session_replication_role = replica;` so no trigger fires, then make keys, rules, indexes and links.
3. Run every migration newer than the copy.
4. Run `checks/check_function_allow_list.sql`, then `checks/check_doors.sql`.

**The whole project is gone or poisoned:** Supabase → Database → Backups → Scheduled backups → Restore, the newest one from before the damage. Everything since then is lost for every product in the project. Tell everybody first. Expect the project to be down while it runs.

## The migrations alone do not rebuild it

`checks/replay_migrations.sh` stops at `140_the_salesperson_can_read_again.sql` (found 19 December; the same before this change). From 148 on, migrations also need the Desk's and Estalon's schemas. Use the picture in `supabase/live/` to start, and the migrations after it.

-- 142a (Chat 2, Desk #778, 12 Dec 2026). v2_session_waiting was declared STABLE,
-- but it proves the session through v2_session_person, which stamps last_seen_at
-- (an UPDATE). PostgREST runs a STABLE function in a READ-ONLY transaction, so on
-- the live API every call failed with 25006 "cannot execute UPDATE in a read-only
-- transaction" and the waiting screen fell back to its generic card. Found by the
-- live phone test; psql on the scratch replay does not run functions read-only,
-- which is why the gate missed it. check_store_access.sql now asserts it.
alter function wholesale_v2.v2_session_waiting(uuid, text) volatile;

-- Run against the demo database. All test rows are rolled back.
BEGIN;
DO $$
DECLARE
    operation text;
BEGIN
    INSERT INTO exhibit(id, exhibition_id, inventory, title)
    VALUES (-1, 1, 'TEST-SYNC-A', 'A'), (-2, 1, 'TEST-SYNC-B', 'B');
    INSERT INTO publication(id, exhibit_id, number, description, author, starts)
    VALUES (-1, -1, 1, 'A', 'curator', CURRENT_TIMESTAMP),
           (-2, -2, 2, 'B', 'curator', CURRENT_TIMESTAMP);
    INSERT INTO sync_session(id, stand_id) VALUES (-1, 'ST-01');

    FOREACH operation IN ARRAY ARRAY['ADD', 'UPDATE', 'KEEP'] LOOP
        INSERT INTO sync_item(session_id, exhibit_id, version_no, action)
        VALUES (-1, -1, 1, operation);
        DELETE FROM sync_item WHERE session_id = -1;
        BEGIN
            INSERT INTO sync_item(session_id, exhibit_id, version_no, action)
            VALUES (-1, -1, 2, operation);
            RAISE EXCEPTION '% accepted the version of another exhibit', operation;
        EXCEPTION WHEN foreign_key_violation THEN
            RAISE NOTICE 'PASS %: own version accepted, foreign version rejected (%)', operation, SQLSTATE;
        END;
    END LOOP;

    INSERT INTO sync_item(session_id, exhibit_id, version_no, action)
    VALUES (-1, -1, 2, 'DELETE');
    IF NOT EXISTS (SELECT 1 FROM sync_item WHERE session_id = -1 AND version_no = 2
                   AND action = 'DELETE' AND installed_no IS NULL) THEN
        RAISE EXCEPTION 'Missing old manifest version';
    END IF;
    RAISE NOTICE 'PASS DELETE: old manifest version retained';
    BEGIN
        UPDATE sync_item SET action = 'KEEP' WHERE session_id = -1;
        RAISE EXCEPTION 'DELETE changed to KEEP with an invalid version';
    EXCEPTION WHEN foreign_key_violation THEN
        RAISE NOTICE 'PASS DELETE to KEEP: foreign version rejected (%)', SQLSTATE;
    END;
END $$;
ROLLBACK;

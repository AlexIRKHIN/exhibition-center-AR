-- DELETE records the old stand manifest, not a version to install.
ALTER TABLE sync_item
    ADD COLUMN installed_no integer GENERATED ALWAYS AS
        (CASE WHEN action <> 'DELETE' THEN version_no END) STORED,
    ADD CONSTRAINT fk_sync_item_publication
        FOREIGN KEY (exhibit_id, installed_no) REFERENCES publication (exhibit_id, number);

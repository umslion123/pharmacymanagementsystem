-- V4: activity log shown on the Admin dashboard.
-- Append-only: rows are inserted, never updated or deleted.

CREATE TABLE activity_logs (
    id          BIGINT       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     BIGINT,                                -- NULL for system events
    action      VARCHAR(50)  NOT NULL,                 -- e.g. USER_CREATED, MEDICINE_ADDED, SALE_COMPLETED
    entity_type VARCHAR(30),                           -- e.g. MEDICINE
    entity_id   BIGINT,
    description VARCHAR(255) NOT NULL,                 -- human-readable sentence
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),

    CONSTRAINT fk_activity_logs_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT
);

CREATE INDEX idx_activity_logs_created_at ON activity_logs (created_at DESC);
CREATE INDEX idx_activity_logs_user       ON activity_logs (user_id);

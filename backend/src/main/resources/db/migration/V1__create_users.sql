-- V1: users (Admins and Pharmacists)
-- Users are never physically deleted: "delete" sets deleted_at (soft delete),
-- so past sales and activity keep pointing at a real row.

CREATE TABLE users (
    id            BIGINT       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    full_name     VARCHAR(100) NOT NULL,
    username      VARCHAR(50)  NOT NULL,
    email         VARCHAR(150) NOT NULL,
    phone         VARCHAR(20),
    password_hash VARCHAR(100) NOT NULL,            -- BCrypt hash, never the plain password
    role          VARCHAR(20)  NOT NULL,
    active        BOOLEAN      NOT NULL DEFAULT TRUE, -- FALSE = cannot log in
    deleted_at    TIMESTAMPTZ,                      -- NULL = not deleted
    last_login_at TIMESTAMPTZ,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),

    CONSTRAINT chk_users_role CHECK (role IN ('ADMIN', 'PHARMACIST'))
);

-- Username and email must be unique (ignoring upper/lower case) among users that are not deleted.
-- A deleted user's username/email can be reused.
CREATE UNIQUE INDEX uq_users_username_active ON users (lower(username)) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX uq_users_email_active    ON users (lower(email))    WHERE deleted_at IS NULL;

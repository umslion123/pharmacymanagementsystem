-- V2: medicines and their stock batches
-- A medicine's stock is NOT stored here: it is the sum of quantity_remaining over its batches.

CREATE TABLE medicines (
    id            BIGINT        GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name          VARCHAR(150)  NOT NULL,            -- brand name
    generic_name  VARCHAR(150),
    manufacturer  VARCHAR(150),
    barcode       VARCHAR(64),
    dosage_form   VARCHAR(30)   NOT NULL,
    strength      VARCHAR(50),                       -- e.g. '500 mg'
    selling_price NUMERIC(12,2) NOT NULL,            -- price of one sellable unit (one pack)
    reorder_level INTEGER       NOT NULL DEFAULT 10, -- at or below this total stock = low stock
    active        BOOLEAN       NOT NULL DEFAULT TRUE, -- FALSE = discontinued
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),

    CONSTRAINT chk_medicines_dosage_form CHECK (dosage_form IN
        ('TABLET', 'CAPSULE', 'SYRUP', 'INJECTION', 'CREAM_OINTMENT', 'DROPS', 'OTHER')),
    CONSTRAINT chk_medicines_price   CHECK (selling_price >= 0),
    CONSTRAINT chk_medicines_reorder CHECK (reorder_level >= 0),
    CONSTRAINT chk_medicines_barcode CHECK (barcode IS NULL OR length(trim(barcode)) > 0)
);

-- A barcode, when present, identifies exactly one medicine.
CREATE UNIQUE INDEX uq_medicines_barcode ON medicines (barcode) WHERE barcode IS NOT NULL;
-- Speeds up searching/sorting by name.
CREATE INDEX idx_medicines_name ON medicines (lower(name));


CREATE TABLE batches (
    id                 BIGINT        GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    medicine_id        BIGINT        NOT NULL,
    batch_number       VARCHAR(50)   NOT NULL,
    manufacture_date   DATE,
    expiry_date        DATE          NOT NULL,
    quantity_received  INTEGER       NOT NULL,
    quantity_remaining INTEGER       NOT NULL,
    purchase_price     NUMERIC(12,2),
    received_by        BIGINT        NOT NULL,
    received_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
    version            BIGINT        NOT NULL DEFAULT 0, -- optimistic locking (stops lost updates)
    created_at         TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ   NOT NULL DEFAULT now(),

    CONSTRAINT fk_batches_medicine    FOREIGN KEY (medicine_id) REFERENCES medicines (id) ON DELETE RESTRICT,
    CONSTRAINT fk_batches_received_by FOREIGN KEY (received_by) REFERENCES users (id)     ON DELETE RESTRICT,
    CONSTRAINT uq_batches_medicine_batch UNIQUE (medicine_id, batch_number),
    CONSTRAINT chk_batches_received  CHECK (quantity_received > 0),
    CONSTRAINT chk_batches_remaining CHECK (quantity_remaining >= 0 AND quantity_remaining <= quantity_received),
    CONSTRAINT chk_batches_dates     CHECK (manufacture_date IS NULL OR expiry_date > manufacture_date),
    CONSTRAINT chk_batches_purchase  CHECK (purchase_price IS NULL OR purchase_price >= 0)
);

-- Picking the earliest-expiring batch of a medicine, and summing its stock.
CREATE INDEX idx_batches_medicine_expiry ON batches (medicine_id, expiry_date);
-- Expiry and near-expiry reports.
CREATE INDEX idx_batches_expiry ON batches (expiry_date);

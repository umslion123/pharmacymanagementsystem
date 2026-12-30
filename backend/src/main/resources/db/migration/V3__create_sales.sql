-- V3: sales (bill header) and sale_items (bill lines)
-- Bills are never edited after they are created. Names and prices are copied
-- onto the bill lines, so an old invoice always reprints exactly as it was issued.

-- Source of the running number in invoice numbers (e.g. INV-20261223-000124).
-- The application builds the text; gaps in the numbers are normal and harmless.
CREATE SEQUENCE invoice_number_seq START WITH 1 INCREMENT BY 1;

CREATE TABLE sales (
    id              BIGINT        GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    invoice_number  VARCHAR(30)   NOT NULL,
    pharmacist_id   BIGINT        NOT NULL,
    customer_name   VARCHAR(100),                       -- optional (walk-in customers)
    subtotal        NUMERIC(12,2) NOT NULL,
    discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    total_amount    NUMERIC(12,2) NOT NULL,
    payment_method  VARCHAR(20)   NOT NULL,
    sold_at         TIMESTAMPTZ   NOT NULL DEFAULT now(),
    created_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),

    CONSTRAINT uq_sales_invoice_number UNIQUE (invoice_number),
    CONSTRAINT fk_sales_pharmacist FOREIGN KEY (pharmacist_id) REFERENCES users (id) ON DELETE RESTRICT,
    CONSTRAINT chk_sales_subtotal  CHECK (subtotal >= 0),
    CONSTRAINT chk_sales_discount  CHECK (discount_amount >= 0 AND discount_amount <= subtotal),
    CONSTRAINT chk_sales_total     CHECK (total_amount = subtotal - discount_amount),
    CONSTRAINT chk_sales_payment   CHECK (payment_method IN ('CASH', 'CARD'))
);

CREATE INDEX idx_sales_sold_at    ON sales (sold_at);
CREATE INDEX idx_sales_pharmacist ON sales (pharmacist_id);


CREATE TABLE sale_items (
    id            BIGINT        GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sale_id       BIGINT        NOT NULL,
    medicine_id   BIGINT        NOT NULL,
    batch_id      BIGINT        NOT NULL,              -- which batch the units came from
    medicine_name VARCHAR(150)  NOT NULL,              -- copy of the name at the time of sale
    quantity      INTEGER       NOT NULL,
    unit_price    NUMERIC(12,2) NOT NULL,              -- copy of the price at the time of sale
    line_total    NUMERIC(12,2) NOT NULL,

    CONSTRAINT fk_sale_items_sale     FOREIGN KEY (sale_id)     REFERENCES sales (id)     ON DELETE RESTRICT,
    CONSTRAINT fk_sale_items_medicine FOREIGN KEY (medicine_id) REFERENCES medicines (id) ON DELETE RESTRICT,
    CONSTRAINT fk_sale_items_batch    FOREIGN KEY (batch_id)    REFERENCES batches (id)   ON DELETE RESTRICT,
    CONSTRAINT chk_sale_items_quantity CHECK (quantity > 0),
    CONSTRAINT chk_sale_items_price    CHECK (unit_price >= 0),
    CONSTRAINT chk_sale_items_total    CHECK (line_total = quantity * unit_price)
);

CREATE INDEX idx_sale_items_sale     ON sale_items (sale_id);
CREATE INDEX idx_sale_items_medicine ON sale_items (medicine_id);
CREATE INDEX idx_sale_items_batch    ON sale_items (batch_id);

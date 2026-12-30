package com.fyp.pharmacy.entity;

/** The allowed dosage forms. Must match the CHECK constraint in migration V2. */
public enum DosageForm {
    TABLET,
    CAPSULE,
    SYRUP,
    INJECTION,
    CREAM_OINTMENT,
    DROPS,
    OTHER
}

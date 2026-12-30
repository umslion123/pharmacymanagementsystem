package com.fyp.pharmacy.entity;

/** The kinds of events written to the activity log. New modules add their own values later. */
public enum ActivityAction {
    USER_CREATED,
    USER_UPDATED,
    USER_ROLE_CHANGED,
    USER_ACTIVATED,
    USER_DEACTIVATED,
    USER_DELETED,
    USER_PASSWORD_RESET,
    PASSWORD_CHANGED,
    MEDICINE_ADDED,
    MEDICINE_UPDATED,
    MEDICINE_DISCONTINUED,
    MEDICINE_REACTIVATED,
    MEDICINE_DELETED,
    BATCH_RECEIVED,
    BATCH_UPDATED,
    SALE_COMPLETED
}

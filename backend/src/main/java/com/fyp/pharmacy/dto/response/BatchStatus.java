package com.fyp.pharmacy.dto.response;

import java.time.LocalDate;

/** The state of one batch. EMPTY is checked first: a sold-out batch needs no attention. */
public enum BatchStatus {
    EMPTY,
    EXPIRED,
    NEAR_EXPIRY,
    OK;

    /** A batch is usable up to and including its expiry date, and expired from the next day. */
    public static BatchStatus of(int quantityRemaining, LocalDate expiryDate, LocalDate today, int nearExpiryDays) {
        if (quantityRemaining <= 0) {
            return EMPTY;
        }
        if (expiryDate.isBefore(today)) {
            return EXPIRED;
        }
        if (!expiryDate.isAfter(today.plusDays(nearExpiryDays))) {
            return NEAR_EXPIRY;
        }
        return OK;
    }
}

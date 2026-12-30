package com.fyp.pharmacy.realtime;

/** Why stock information changed. Sent to the browsers so they know what to refresh. */
public enum StockChangeReason {
    SALE,
    BATCH_RECEIVED,
    BATCH_UPDATED,
    MEDICINE_CHANGED
}

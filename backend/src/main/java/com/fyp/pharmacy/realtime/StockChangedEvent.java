package com.fyp.pharmacy.realtime;

import java.util.Set;

/**
 * "Something about these medicines' stock changed." Services publish it inside their transaction;
 * StockEventHub sends it to the browsers only AFTER the transaction has been committed, so a
 * browser that reacts to it always reads the new data.
 */
public record StockChangedEvent(Set<Long> medicineIds, StockChangeReason reason) {

    public StockChangedEvent {
        medicineIds = Set.copyOf(medicineIds);
    }
}

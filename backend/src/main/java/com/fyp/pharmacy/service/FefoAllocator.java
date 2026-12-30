package com.fyp.pharmacy.service;

import com.fyp.pharmacy.entity.Batch;
import java.util.ArrayList;
import java.util.List;

/**
 * First-Expired-First-Out: decides which batches the units of a sale are taken from.
 * The batches must already be sorted earliest expiry first. This class only does the
 * arithmetic (no database), which keeps the rule easy to read and to test.
 */
final class FefoAllocator {

    /** "Take this many units from this batch." */
    record Allocation(Batch batch, int quantity) {
    }

    private FefoAllocator() {
    }

    /** Total units still in these batches. */
    static long available(List<Batch> batches) {
        long total = 0;
        for (Batch batch : batches) {
            total += batch.getQuantityRemaining();
        }
        return total;
    }

    /**
     * Takes "needed" units from the batches in order, lowers each batch's quantityRemaining
     * and returns what was taken from where. Call available(...) first: this method throws
     * IllegalArgumentException if there is not enough stock.
     */
    static List<Allocation> allocate(List<Batch> batches, int needed) {
        if (needed <= 0) {
            throw new IllegalArgumentException("needed must be positive");
        }
        if (available(batches) < needed) {
            throw new IllegalArgumentException("not enough stock");
        }
        List<Allocation> result = new ArrayList<>();
        int stillNeeded = needed;
        for (Batch batch : batches) {
            if (stillNeeded == 0) {
                break;
            }
            int take = Math.min(stillNeeded, batch.getQuantityRemaining());
            if (take <= 0) {
                continue;
            }
            batch.setQuantityRemaining(batch.getQuantityRemaining() - take);
            result.add(new Allocation(batch, take));
            stillNeeded -= take;
        }
        return result;
    }
}

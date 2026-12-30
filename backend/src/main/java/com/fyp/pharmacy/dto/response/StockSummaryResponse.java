package com.fyp.pharmacy.dto.response;

/**
 * Numbers for the pharmacist dashboard.
 * lowStockMedicines includes the out-of-stock ones (it matches the low-stock list);
 * outOfStockMedicines is the subset with nothing left. Both count active medicines only.
 * The batch counts only include batches that still hold stock.
 */
public record StockSummaryResponse(
        long activeMedicines,
        long outOfStockMedicines,
        long lowStockMedicines,
        long nearExpiryBatches,
        long expiredBatches,
        int nearExpiryDays) {
}

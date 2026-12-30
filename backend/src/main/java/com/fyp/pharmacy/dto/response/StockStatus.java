package com.fyp.pharmacy.dto.response;

/** Where a medicine's available stock stands compared with its reorder level. */
public enum StockStatus {
    IN_STOCK,
    LOW_STOCK,
    OUT_OF_STOCK;

    public static StockStatus of(long availableStock, int reorderLevel) {
        if (availableStock <= 0) {
            return OUT_OF_STOCK;
        }
        return availableStock <= reorderLevel ? LOW_STOCK : IN_STOCK;
    }
}

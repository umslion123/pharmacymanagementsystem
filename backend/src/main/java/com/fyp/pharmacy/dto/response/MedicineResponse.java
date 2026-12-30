package com.fyp.pharmacy.dto.response;

import com.fyp.pharmacy.entity.DosageForm;
import com.fyp.pharmacy.entity.Medicine;
import java.math.BigDecimal;
import java.time.Instant;

/**
 * What the pages receive for a medicine. availableStock counts only batches that are not
 * expired, because expired stock cannot be sold.
 */
public record MedicineResponse(
        Long id,
        String name,
        String genericName,
        String manufacturer,
        String barcode,
        DosageForm dosageForm,
        String strength,
        BigDecimal sellingPrice,
        int reorderLevel,
        boolean active,
        long availableStock,
        StockStatus stockStatus,
        Instant createdAt,
        Instant updatedAt) {

    public static MedicineResponse from(Medicine medicine, long availableStock) {
        return new MedicineResponse(medicine.getId(), medicine.getName(), medicine.getGenericName(),
                medicine.getManufacturer(), medicine.getBarcode(), medicine.getDosageForm(),
                medicine.getStrength(), medicine.getSellingPrice(), medicine.getReorderLevel(),
                medicine.isActive(), availableStock,
                StockStatus.of(availableStock, medicine.getReorderLevel()),
                medicine.getCreatedAt(), medicine.getUpdatedAt());
    }

    /** Builds a response from one row of [Medicine, availableStock] returned by the repository. */
    public static MedicineResponse fromRow(Object[] row) {
        return from((Medicine) row[0], ((Number) row[1]).longValue());
    }
}

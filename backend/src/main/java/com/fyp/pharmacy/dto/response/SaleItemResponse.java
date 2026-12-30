package com.fyp.pharmacy.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;

/** One bill line. batchNumber and batchExpiryDate say which batch the units came from. */
public record SaleItemResponse(
        Long id,
        Long medicineId,
        Long batchId,
        String batchNumber,
        LocalDate batchExpiryDate,
        String medicineName,
        int quantity,
        BigDecimal unitPrice,
        BigDecimal lineTotal) {
}

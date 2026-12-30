package com.fyp.pharmacy.dto.response;

import com.fyp.pharmacy.entity.Batch;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;

/** What the pages receive for a batch. daysToExpiry is negative once the batch has expired. */
public record BatchResponse(
        Long id,
        Long medicineId,
        String batchNumber,
        LocalDate manufactureDate,
        LocalDate expiryDate,
        int quantityReceived,
        int quantityRemaining,
        BigDecimal purchasePrice,
        Long receivedBy,
        Instant receivedAt,
        BatchStatus status,
        long daysToExpiry) {

    public static BatchResponse from(Batch batch, LocalDate today, int nearExpiryDays) {
        return new BatchResponse(batch.getId(), batch.getMedicineId(), batch.getBatchNumber(),
                batch.getManufactureDate(), batch.getExpiryDate(), batch.getQuantityReceived(),
                batch.getQuantityRemaining(), batch.getPurchasePrice(), batch.getReceivedBy(),
                batch.getReceivedAt(),
                BatchStatus.of(batch.getQuantityRemaining(), batch.getExpiryDate(), today, nearExpiryDays),
                ChronoUnit.DAYS.between(today, batch.getExpiryDate()));
    }
}

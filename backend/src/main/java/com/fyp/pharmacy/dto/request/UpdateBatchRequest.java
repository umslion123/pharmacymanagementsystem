package com.fyp.pharmacy.dto.request;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * JSON sent to PUT /api/pharmacist/batches/{id}: corrects a batch (a typing mistake, or a
 * physical stock count that differs from the system). The values sent are the corrected ones.
 */
public record UpdateBatchRequest(
        @NotBlank(message = "Batch number is required")
        @Size(max = 50, message = "Batch number must be at most 50 characters")
        String batchNumber,

        LocalDate manufactureDate,

        @NotNull(message = "Expiry date is required")
        LocalDate expiryDate,

        @NotNull(message = "Quantity received is required")
        @Min(value = 1, message = "Quantity received must be at least 1")
        @Max(value = 1000000, message = "Quantity received is too large")
        Integer quantityReceived,

        @NotNull(message = "Quantity remaining is required")
        @Min(value = 0, message = "Quantity remaining cannot be negative")
        @Max(value = 1000000, message = "Quantity remaining is too large")
        Integer quantityRemaining,

        @DecimalMin(value = "0.00", message = "Purchase price cannot be negative")
        @Digits(integer = 10, fraction = 2, message = "Purchase price can have at most 2 decimal places")
        BigDecimal purchasePrice) {
}

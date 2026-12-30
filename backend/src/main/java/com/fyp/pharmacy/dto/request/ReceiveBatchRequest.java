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
 * JSON sent to POST /api/pharmacist/medicines/{id}/batches: new stock arriving.
 * Dates are written like 2027-05-31. manufactureDate and purchasePrice are optional.
 */
public record ReceiveBatchRequest(
        @NotBlank(message = "Batch number is required")
        @Size(max = 50, message = "Batch number must be at most 50 characters")
        String batchNumber,

        LocalDate manufactureDate,

        @NotNull(message = "Expiry date is required")
        LocalDate expiryDate,

        @NotNull(message = "Quantity is required")
        @Min(value = 1, message = "Quantity must be at least 1")
        @Max(value = 1000000, message = "Quantity is too large")
        Integer quantity,

        @DecimalMin(value = "0.00", message = "Purchase price cannot be negative")
        @Digits(integer = 10, fraction = 2, message = "Purchase price can have at most 2 decimal places")
        BigDecimal purchasePrice) {
}

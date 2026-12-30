package com.fyp.pharmacy.dto.request;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

/** One line of a sale: which medicine and how many packs. */
public record SaleItemRequest(
        @NotNull(message = "Medicine is required")
        Long medicineId,

        @NotNull(message = "Quantity is required")
        @Min(value = 1, message = "Quantity must be at least 1")
        @Max(value = 10000, message = "Quantity is too large")
        Integer quantity) {
}

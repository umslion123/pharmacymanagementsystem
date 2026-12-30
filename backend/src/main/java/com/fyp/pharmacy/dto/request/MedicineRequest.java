package com.fyp.pharmacy.dto.request;

import com.fyp.pharmacy.entity.DosageForm;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;

/**
 * JSON sent to POST /api/pharmacist/medicines (create) and PUT /api/pharmacist/medicines/{id} (update).
 * Optional fields can be left out or null. "active" is only used when updating:
 * false = discontinue the medicine, true = bring it back (left out = no change).
 */
public record MedicineRequest(
        @NotBlank(message = "Medicine name is required")
        @Size(max = 150, message = "Name must be at most 150 characters")
        String name,

        @Size(max = 150, message = "Generic name must be at most 150 characters")
        String genericName,

        @Size(max = 150, message = "Manufacturer must be at most 150 characters")
        String manufacturer,

        @Size(max = 64, message = "Barcode must be at most 64 characters")
        String barcode,

        @NotNull(message = "Dosage form is required")
        DosageForm dosageForm,

        @Size(max = 50, message = "Strength must be at most 50 characters")
        String strength,

        @NotNull(message = "Selling price is required")
        @DecimalMin(value = "0.01", message = "Selling price must be greater than 0")
        @Digits(integer = 10, fraction = 2, message = "Selling price can have at most 2 decimal places")
        BigDecimal sellingPrice,

        @NotNull(message = "Reorder level is required")
        @Min(value = 0, message = "Reorder level cannot be negative")
        @Max(value = 100000, message = "Reorder level is too large")
        Integer reorderLevel,

        Boolean active) {
}

package com.fyp.pharmacy.dto.request;

import com.fyp.pharmacy.entity.PaymentMethod;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.List;

/**
 * JSON sent to POST /api/pharmacist/sales. Only the medicine and quantity of each line are sent:
 * the server picks the batches and takes the prices from the database. customerName and
 * discountAmount are optional (a missing discount means 0).
 */
public record CreateSaleRequest(
        @Size(max = 100, message = "Customer name must be at most 100 characters")
        String customerName,

        @NotNull(message = "Payment method is required")
        PaymentMethod paymentMethod,

        @DecimalMin(value = "0.00", message = "Discount cannot be negative")
        @Digits(integer = 10, fraction = 2, message = "Discount can have at most 2 decimal places")
        BigDecimal discountAmount,

        @NotEmpty(message = "Add at least one item")
        @Size(max = 100, message = "A bill can have at most 100 items")
        @Valid
        List<SaleItemRequest> items) {
}

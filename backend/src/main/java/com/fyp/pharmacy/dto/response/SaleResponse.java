package com.fyp.pharmacy.dto.response;

import com.fyp.pharmacy.entity.PaymentMethod;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

/** A complete bill: header plus lines. */
public record SaleResponse(
        Long id,
        String invoiceNumber,
        Long pharmacistId,
        String pharmacistName,
        String customerName,
        BigDecimal subtotal,
        BigDecimal discountAmount,
        BigDecimal totalAmount,
        PaymentMethod paymentMethod,
        Instant soldAt,
        List<SaleItemResponse> items) {
}

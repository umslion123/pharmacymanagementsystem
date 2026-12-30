package com.fyp.pharmacy.dto.response;

import com.fyp.pharmacy.entity.PaymentMethod;
import com.fyp.pharmacy.entity.Sale;
import java.math.BigDecimal;
import java.time.Instant;

/** One row of the bill history list (no lines; open one bill to see them). unitsSold counts all packs on the bill. */
public record SaleSummaryResponse(
        Long id,
        String invoiceNumber,
        String customerName,
        String pharmacistName,
        BigDecimal totalAmount,
        PaymentMethod paymentMethod,
        Instant soldAt,
        long unitsSold) {

    /** Builds a response from one row of [Sale, pharmacist name, units] returned by the repository. */
    public static SaleSummaryResponse fromRow(Object[] row) {
        Sale sale = (Sale) row[0];
        return new SaleSummaryResponse(sale.getId(), sale.getInvoiceNumber(), sale.getCustomerName(),
                (String) row[1], sale.getTotalAmount(), sale.getPaymentMethod(), sale.getSoldAt(),
                ((Number) row[2]).longValue());
    }
}

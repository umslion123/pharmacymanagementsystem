package com.fyp.pharmacy.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;

/** Bills and money taken on one day (the day follows app.stock.timezone). */
public record SalesSummaryResponse(LocalDate date, long salesCount, BigDecimal revenue) {
}

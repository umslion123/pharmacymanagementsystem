package com.fyp.pharmacy.config;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.ZoneId;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

/**
 * Stock rules read from "app.stock" in application.yml.
 *
 * nearExpiryDays: a batch that expires within this many days is "near expiry".
 * timezone: decides what "today" means. A medicine is usable up to and including its expiry
 * date, and is expired from the next day.
 */
@Validated
@ConfigurationProperties(prefix = "app.stock")
public record StockProperties(
        @DefaultValue("90") @Min(1) @Max(365) int nearExpiryDays,
        @DefaultValue("Asia/Karachi") @NotBlank String timezone) {

    public StockProperties {
        try {
            ZoneId.of(timezone);
        } catch (DateTimeException ex) {
            throw new IllegalArgumentException("app.stock.timezone is not a valid time zone: " + timezone, ex);
        }
    }

    public ZoneId zoneId() {
        return ZoneId.of(timezone);
    }

    /** Today's date in the pharmacy's time zone. */
    public LocalDate today() {
        return LocalDate.now(zoneId());
    }
}

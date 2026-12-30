package com.fyp.pharmacy.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * The pharmacy's own details, printed at the top of every invoice. Read from "app.pharmacy"
 * in application.yml (set PHARMACY_NAME, PHARMACY_ADDRESS and PHARMACY_PHONE in backend/.env).
 * Address and phone may be empty.
 */
@ConfigurationProperties(prefix = "app.pharmacy")
public record PharmacyProperties(
        @DefaultValue("Pharmacy Management System") String name,
        @DefaultValue("") String address,
        @DefaultValue("") String phone) {
}

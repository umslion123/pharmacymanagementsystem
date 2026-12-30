package com.fyp.pharmacy.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Settings under "app.bootstrap-admin": the very first admin account. */
@ConfigurationProperties(prefix = "app.bootstrap-admin")
public record BootstrapAdminProperties(
        String fullName,
        String username,
        String email,
        String password) {
}

package com.fyp.pharmacy.config;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

/** Settings under "app.jwt" in application.yml. The app refuses to start if they are invalid. */
@Validated
@ConfigurationProperties(prefix = "app.jwt")
public record JwtProperties(
        @NotBlank @Size(min = 32, message = "JWT_SECRET must be at least 32 characters long")
        String secret,
        @Min(5) long expirationMinutes,
        @NotBlank String issuer) {
}

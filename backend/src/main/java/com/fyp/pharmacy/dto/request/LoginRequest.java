package com.fyp.pharmacy.dto.request;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** JSON sent to POST /api/auth/login. "username" may contain the username or the email. */
public record LoginRequest(
        @NotBlank(message = "Username or email is required")
        @Size(max = 150, message = "Username or email is too long")
        String username,

        @NotBlank(message = "Password is required")
        @Size(max = 128, message = "Password is too long")
        String password) {
}

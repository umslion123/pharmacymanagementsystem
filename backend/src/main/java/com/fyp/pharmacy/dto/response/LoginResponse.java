package com.fyp.pharmacy.dto.response;

import java.time.Instant;

/** JSON returned after a successful login. The frontend sends accessToken on every later request. */
public record LoginResponse(String accessToken, String tokenType, Instant expiresAt, UserSummary user) {
}

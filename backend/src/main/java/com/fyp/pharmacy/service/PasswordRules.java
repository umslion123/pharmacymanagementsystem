package com.fyp.pharmacy.service;

import com.fyp.pharmacy.exception.BusinessRuleException;
import java.nio.charset.StandardCharsets;

/** The one place that decides what a valid new password looks like. */
public final class PasswordRules {

    private static final int MIN_LENGTH = 8;
    /** BCrypt cannot handle more than 72 bytes. */
    private static final int MAX_BYTES = 72;

    private PasswordRules() {
    }

    public static void validate(String password) {
        if (password == null
                || password.length() < MIN_LENGTH
                || password.getBytes(StandardCharsets.UTF_8).length > MAX_BYTES) {
            throw new BusinessRuleException("Password must be 8 to 72 characters long");
        }
    }
}

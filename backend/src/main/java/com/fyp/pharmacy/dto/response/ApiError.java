package com.fyp.pharmacy.dto.response;

import java.time.Instant;
import java.util.Map;

/** The one error format our API returns. fieldErrors is empty unless a form field was invalid. */
public record ApiError(
        Instant timestamp,
        int status,
        String error,
        String message,
        Map<String, String> fieldErrors) {
}

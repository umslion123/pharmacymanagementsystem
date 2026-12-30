package com.fyp.pharmacy.dto.response;

import java.time.Instant;

/** One line of the activity feed. userName is null for events caused by the system. */
public record ActivityLogResponse(
        Long id,
        Long userId,
        String userName,
        String action,
        String entityType,
        Long entityId,
        String description,
        Instant createdAt) {
}

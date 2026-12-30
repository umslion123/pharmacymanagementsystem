package com.fyp.pharmacy.dto.request;

import jakarta.validation.constraints.NotNull;

/** JSON sent to PATCH /api/admin/users/{id}/status: {"active": true} or {"active": false}. */
public record UpdateStatusRequest(
        @NotNull(message = "active must be true or false")
        Boolean active) {
}

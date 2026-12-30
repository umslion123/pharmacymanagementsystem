package com.fyp.pharmacy.dto.response;

import com.fyp.pharmacy.entity.Role;
import com.fyp.pharmacy.entity.User;
import java.time.Instant;

/** What the Admin pages receive for a user. Never includes the password hash. */
public record UserResponse(
        Long id,
        String fullName,
        String username,
        String email,
        String phone,
        Role role,
        boolean active,
        Instant lastLoginAt,
        Instant createdAt,
        Instant updatedAt) {

    public static UserResponse from(User user) {
        return new UserResponse(user.getId(), user.getFullName(), user.getUsername(), user.getEmail(),
                user.getPhone(), user.getRole(), user.isActive(), user.getLastLoginAt(),
                user.getCreatedAt(), user.getUpdatedAt());
    }
}

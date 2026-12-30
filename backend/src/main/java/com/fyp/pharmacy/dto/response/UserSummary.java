package com.fyp.pharmacy.dto.response;

import com.fyp.pharmacy.entity.Role;
import com.fyp.pharmacy.entity.User;

/** Safe public view of a user: never includes the password hash. */
public record UserSummary(Long id, String fullName, String username, String email, Role role) {

    public static UserSummary from(User user) {
        return new UserSummary(user.getId(), user.getFullName(), user.getUsername(),
                user.getEmail(), user.getRole());
    }
}

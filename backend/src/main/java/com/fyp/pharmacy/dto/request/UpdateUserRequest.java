package com.fyp.pharmacy.dto.request;

import com.fyp.pharmacy.entity.Role;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** JSON sent to PUT /api/admin/users/{id}. The username cannot be changed after creation. */
public record UpdateUserRequest(
        @NotBlank(message = "Full name is required")
        @Size(min = 2, max = 100, message = "Full name must be 2 to 100 characters")
        String fullName,

        @NotBlank(message = "Email is required")
        @Email(message = "Enter a valid email address")
        @Size(max = 150, message = "Email is too long")
        String email,

        @Pattern(regexp = "^[0-9+()\\- ]{7,20}$", message = "Enter a valid phone number")
        String phone,

        @NotNull(message = "Role is required")
        Role role) {
}

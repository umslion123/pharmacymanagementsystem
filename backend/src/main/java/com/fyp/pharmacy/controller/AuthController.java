package com.fyp.pharmacy.controller;

import com.fyp.pharmacy.dto.request.ChangePasswordRequest;
import com.fyp.pharmacy.dto.request.LoginRequest;
import com.fyp.pharmacy.dto.response.LoginResponse;
import com.fyp.pharmacy.dto.response.UserSummary;
import com.fyp.pharmacy.entity.Role;
import com.fyp.pharmacy.service.AuthService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Login endpoints. There is no logout endpoint: the token is stateless,
 * so "logout" simply means the frontend throws its copy away.
 */
@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService authService;

    public AuthController(AuthService authService) {
        this.authService = authService;
    }

    /** Login for any role. The web pages use the two role-specific endpoints below instead. */
    @PostMapping("/login")
    public LoginResponse login(@Valid @RequestBody LoginRequest request) {
        return authService.login(request);
    }

    /** The Admin login page: only an Admin account gets a token (a Pharmacist gets 403). */
    @PostMapping("/admin/login")
    public LoginResponse adminLogin(@Valid @RequestBody LoginRequest request) {
        return authService.login(request, Role.ADMIN);
    }

    /** The Pharmacist login page: only a Pharmacist account gets a token (an Admin gets 403). */
    @PostMapping("/pharmacist/login")
    public LoginResponse pharmacistLogin(@Valid @RequestBody LoginRequest request) {
        return authService.login(request, Role.PHARMACIST);
    }

    /** Returns the logged-in user (used by the frontend on page load and for the Profile page). */
    @GetMapping("/me")
    public UserSummary me(Authentication authentication) {
        return authService.currentUser(Long.parseLong(authentication.getName()));
    }

    /** Any logged-in user (Admin or Pharmacist) can change their own password. */
    @PutMapping("/me/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void changePassword(@Valid @RequestBody ChangePasswordRequest request,
                               Authentication authentication) {
        authService.changePassword(Long.parseLong(authentication.getName()), request);
    }
}

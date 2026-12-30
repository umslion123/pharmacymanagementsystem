package com.fyp.pharmacy.service;

import com.fyp.pharmacy.dto.request.ChangePasswordRequest;
import com.fyp.pharmacy.dto.request.LoginRequest;
import com.fyp.pharmacy.dto.response.LoginResponse;
import com.fyp.pharmacy.dto.response.UserSummary;
import com.fyp.pharmacy.entity.ActivityAction;
import com.fyp.pharmacy.entity.Role;
import com.fyp.pharmacy.entity.User;
import com.fyp.pharmacy.exception.AccountDisabledException;
import com.fyp.pharmacy.exception.BusinessRuleException;
import com.fyp.pharmacy.exception.InvalidCredentialsException;
import com.fyp.pharmacy.exception.WrongLoginPageException;
import com.fyp.pharmacy.repository.UserRepository;
import com.fyp.pharmacy.security.JwtService;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Login logic: check the password, then hand out a token. Also lets users change their own password. */
@Service
public class AuthService {

    /** BCrypt only accepts passwords up to 72 bytes; longer ones can never be a valid password here. */
    private static final int BCRYPT_MAX_BYTES = 72;

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final ActivityLogService activityLogService;

    public AuthService(UserRepository userRepository, PasswordEncoder passwordEncoder,
                       JwtService jwtService, ActivityLogService activityLogService) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.activityLogService = activityLogService;
    }

    /** Login for any role (kept for tools such as Postman). The web pages use the role-specific version. */
    @Transactional
    public LoginResponse login(LoginRequest request) {
        return login(request, null);
    }

    /**
     * Login for one role only. The password is checked first, so a wrong role is only revealed
     * to someone who knows the right password, and no token is issued for the wrong role.
     *
     * @param requiredRole the role this login page is for, or null to allow any role
     */
    @Transactional
    public LoginResponse login(LoginRequest request, Role requiredRole) {
        String password = request.password();
        if (password.getBytes(StandardCharsets.UTF_8).length > BCRYPT_MAX_BYTES) {
            throw new InvalidCredentialsException();
        }

        // Same error for "no such user" and "wrong password", so attackers learn nothing.
        User user = userRepository.findByLogin(request.username().trim())
                .orElseThrow(InvalidCredentialsException::new);
        if (!passwordEncoder.matches(password, user.getPasswordHash())) {
            throw new InvalidCredentialsException();
        }
        if (!user.isActive()) {
            throw new AccountDisabledException();
        }
        if (requiredRole != null && user.getRole() != requiredRole) {
            throw new WrongLoginPageException(requiredRole);
        }

        user.setLastLoginAt(Instant.now());
        JwtService.IssuedToken token = jwtService.issue(user);
        return new LoginResponse(token.value(), "Bearer", token.expiresAt(), UserSummary.from(user));
    }

    @Transactional(readOnly = true)
    public UserSummary currentUser(long userId) {
        return userRepository.findByIdAndDeletedAtIsNull(userId)
                .map(UserSummary::from)
                .orElseThrow(InvalidCredentialsException::new);
    }

    /**
     * Changes the logged-in user's own password. A wrong current password is reported as a
     * normal 400 error (not 401), so the frontend does not mistake it for an expired login.
     */
    @Transactional
    public void changePassword(long userId, ChangePasswordRequest request) {
        User user = userRepository.findByIdAndDeletedAtIsNull(userId)
                .orElseThrow(InvalidCredentialsException::new);

        PasswordRules.validate(request.newPassword());
        String current = request.currentPassword();
        if (current.getBytes(StandardCharsets.UTF_8).length > BCRYPT_MAX_BYTES
                || !passwordEncoder.matches(current, user.getPasswordHash())) {
            throw new BusinessRuleException("Current password is incorrect");
        }

        user.setPasswordHash(passwordEncoder.encode(request.newPassword()));
        activityLogService.log(userId, ActivityAction.PASSWORD_CHANGED, "USER", userId,
                "Changed own password");
    }
}

package com.fyp.pharmacy.service;

import com.fyp.pharmacy.dto.request.CreateUserRequest;
import com.fyp.pharmacy.dto.request.UpdateUserRequest;
import com.fyp.pharmacy.dto.response.PageResponse;
import com.fyp.pharmacy.dto.response.UserResponse;
import com.fyp.pharmacy.entity.ActivityAction;
import com.fyp.pharmacy.entity.Role;
import com.fyp.pharmacy.entity.User;
import com.fyp.pharmacy.exception.BusinessRuleException;
import com.fyp.pharmacy.exception.DuplicateResourceException;
import com.fyp.pharmacy.exception.ResourceNotFoundException;
import com.fyp.pharmacy.repository.UserRepository;
import java.time.Instant;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Everything an Admin can do to users. Each method that changes data also writes an
 * activity-log entry, in the same transaction.
 *
 * Safety rules: an Admin cannot change the role of, deactivate or delete their own
 * account. Since the person doing it is always an active Admin, the system can never end
 * up with no active Admin.
 */
@Service
public class AdminUserService {

    private static final String ENTITY_TYPE = "USER";

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final ActivityLogService activityLogService;

    public AdminUserService(UserRepository userRepository, PasswordEncoder passwordEncoder,
                            ActivityLogService activityLogService) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.activityLogService = activityLogService;
    }

    @Transactional(readOnly = true)
    public PageResponse<UserResponse> list(String search, Role role, Boolean active, int page, int size) {
        int safeSize = Math.min(Math.max(size, 1), 100);
        int safePage = Math.max(page, 0);
        Pageable pageable = PageRequest.of(safePage, safeSize,
                Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by("id")));
        return PageResponse.from(userRepository.search(search, role, active, pageable), UserResponse::from);
    }

    @Transactional(readOnly = true)
    public UserResponse get(long id) {
        return UserResponse.from(getExisting(id));
    }

    @Transactional
    public UserResponse create(CreateUserRequest request, long actorId) {
        PasswordRules.validate(request.password());
        String username = request.username().trim();
        String email = request.email().trim();

        if (userRepository.existsByUsernameIgnoreCaseAndDeletedAtIsNull(username)) {
            throw new DuplicateResourceException("Username is already taken");
        }
        if (userRepository.existsByEmailIgnoreCaseAndDeletedAtIsNull(email)) {
            throw new DuplicateResourceException("Email is already in use");
        }

        User user = new User();
        user.setFullName(request.fullName().trim());
        user.setUsername(username);
        user.setEmail(email);
        user.setPhone(blankToNull(request.phone()));
        user.setPasswordHash(passwordEncoder.encode(request.password()));
        user.setRole(request.role());
        user.setActive(true);
        User saved = userRepository.saveAndFlush(user);

        activityLogService.log(actorId, ActivityAction.USER_CREATED, ENTITY_TYPE, saved.getId(),
                "Created " + saved.getRole() + " account '" + username + "'");
        return UserResponse.from(saved);
    }

    @Transactional
    public UserResponse update(long id, UpdateUserRequest request, long actorId) {
        User user = getExisting(id);
        Role oldRole = user.getRole();
        Role newRole = request.role();

        if (newRole != oldRole && id == actorId) {
            throw new BusinessRuleException("You cannot change your own role");
        }
        String email = request.email().trim();
        if (userRepository.existsByEmailIgnoreCaseAndDeletedAtIsNullAndIdNot(email, id)) {
            throw new DuplicateResourceException("Email is already in use");
        }

        user.setFullName(request.fullName().trim());
        user.setEmail(email);
        user.setPhone(blankToNull(request.phone()));
        user.setRole(newRole);
        User saved = userRepository.saveAndFlush(user);

        if (newRole != oldRole) {
            activityLogService.log(actorId, ActivityAction.USER_ROLE_CHANGED, ENTITY_TYPE, id,
                    "Changed role of '" + saved.getUsername() + "' from " + oldRole + " to " + newRole);
        } else {
            activityLogService.log(actorId, ActivityAction.USER_UPDATED, ENTITY_TYPE, id,
                    "Updated details of '" + saved.getUsername() + "'");
        }
        return UserResponse.from(saved);
    }

    @Transactional
    public UserResponse setActive(long id, boolean active, long actorId) {
        User user = getExisting(id);
        if (!active && id == actorId) {
            throw new BusinessRuleException("You cannot deactivate your own account");
        }
        if (user.isActive() == active) {
            return UserResponse.from(user); // nothing to change, nothing to log
        }

        user.setActive(active);
        User saved = userRepository.saveAndFlush(user);
        activityLogService.log(actorId,
                active ? ActivityAction.USER_ACTIVATED : ActivityAction.USER_DEACTIVATED,
                ENTITY_TYPE, id,
                (active ? "Activated" : "Deactivated") + " account '" + saved.getUsername() + "'");
        return UserResponse.from(saved);
    }

    @Transactional
    public void resetPassword(long id, String newPassword, long actorId) {
        PasswordRules.validate(newPassword);
        User user = getExisting(id);
        user.setPasswordHash(passwordEncoder.encode(newPassword));
        userRepository.saveAndFlush(user);
        activityLogService.log(actorId, ActivityAction.USER_PASSWORD_RESET, ENTITY_TYPE, id,
                "Reset password of '" + user.getUsername() + "'");
    }

    /** Soft delete: the row stays (past bills and logs still point at it) but the user disappears. */
    @Transactional
    public void delete(long id, long actorId) {
        if (id == actorId) {
            throw new BusinessRuleException("You cannot delete your own account");
        }
        User user = getExisting(id);
        user.setDeletedAt(Instant.now());
        user.setActive(false);
        userRepository.saveAndFlush(user);
        activityLogService.log(actorId, ActivityAction.USER_DELETED, ENTITY_TYPE, id,
                "Deleted account '" + user.getUsername() + "'");
    }

    private User getExisting(long id) {
        return userRepository.findByIdAndDeletedAtIsNull(id)
                .orElseThrow(() -> new ResourceNotFoundException("User not found"));
    }

    private static String blankToNull(String value) {
        return (value == null || value.isBlank()) ? null : value.trim();
    }
}

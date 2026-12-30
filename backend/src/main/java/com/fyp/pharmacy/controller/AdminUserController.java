package com.fyp.pharmacy.controller;

import com.fyp.pharmacy.dto.request.CreateUserRequest;
import com.fyp.pharmacy.dto.request.ResetPasswordRequest;
import com.fyp.pharmacy.dto.request.UpdateStatusRequest;
import com.fyp.pharmacy.dto.request.UpdateUserRequest;
import com.fyp.pharmacy.dto.response.PageResponse;
import com.fyp.pharmacy.dto.response.UserResponse;
import com.fyp.pharmacy.entity.Role;
import com.fyp.pharmacy.service.AdminUserService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** User management for Admins. SecurityConfig already limits /api/admin/** to the ADMIN role. */
@RestController
@RequestMapping("/api/admin/users")
public class AdminUserController {

    private final AdminUserService adminUserService;

    public AdminUserController(AdminUserService adminUserService) {
        this.adminUserService = adminUserService;
    }

    /** List and search. All parameters are optional: ?search=ali&role=PHARMACIST&active=true&page=0&size=20 */
    @GetMapping
    public PageResponse<UserResponse> list(
            @RequestParam(name = "search", required = false) String search,
            @RequestParam(name = "role", required = false) Role role,
            @RequestParam(name = "active", required = false) Boolean active,
            @RequestParam(name = "page", defaultValue = "0") int page,
            @RequestParam(name = "size", defaultValue = "20") int size) {
        return adminUserService.list(search, role, active, page, size);
    }

    @GetMapping("/{id}")
    public UserResponse get(@PathVariable("id") long id) {
        return adminUserService.get(id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public UserResponse create(@Valid @RequestBody CreateUserRequest request, Authentication authentication) {
        return adminUserService.create(request, actorId(authentication));
    }

    @PutMapping("/{id}")
    public UserResponse update(@PathVariable("id") long id,
                               @Valid @RequestBody UpdateUserRequest request,
                               Authentication authentication) {
        return adminUserService.update(id, request, actorId(authentication));
    }

    /** Activate or deactivate: body {"active": true} or {"active": false}. */
    @PatchMapping("/{id}/status")
    public UserResponse setStatus(@PathVariable("id") long id,
                                  @Valid @RequestBody UpdateStatusRequest request,
                                  Authentication authentication) {
        return adminUserService.setActive(id, request.active(), actorId(authentication));
    }

    @PutMapping("/{id}/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void resetPassword(@PathVariable("id") long id,
                              @Valid @RequestBody ResetPasswordRequest request,
                              Authentication authentication) {
        adminUserService.resetPassword(id, request.newPassword(), actorId(authentication));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable("id") long id, Authentication authentication) {
        adminUserService.delete(id, actorId(authentication));
    }

    /** The token's subject is the logged-in user's id (see DatabaseUserJwtConverter). */
    private long actorId(Authentication authentication) {
        return Long.parseLong(authentication.getName());
    }
}

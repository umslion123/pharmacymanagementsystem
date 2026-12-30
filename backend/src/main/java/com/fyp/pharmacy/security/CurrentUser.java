package com.fyp.pharmacy.security;

import org.springframework.security.core.Authentication;

/** Small helper: who is calling? The token's subject is the user's id (see DatabaseUserJwtConverter). */
public final class CurrentUser {

    private CurrentUser() {
    }

    public static long id(Authentication authentication) {
        return Long.parseLong(authentication.getName());
    }
}

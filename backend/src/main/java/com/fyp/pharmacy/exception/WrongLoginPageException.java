package com.fyp.pharmacy.exception;

import com.fyp.pharmacy.entity.Role;

/**
 * The username and password were right, but the account belongs to the other role
 * (for example an Admin trying the Pharmacist login). No token is handed out.
 */
public class WrongLoginPageException extends RuntimeException {

    public WrongLoginPageException(Role loginPageRole) {
        super("This account is not " + article(loginPageRole) + " account. Please use the "
                + label(otherRole(loginPageRole)) + " login instead.");
    }

    private static Role otherRole(Role role) {
        return role == Role.ADMIN ? Role.PHARMACIST : Role.ADMIN;
    }

    private static String label(Role role) {
        return role == Role.ADMIN ? "Admin" : "Pharmacist";
    }

    private static String article(Role role) {
        return role == Role.ADMIN ? "an Admin" : "a Pharmacist";
    }
}

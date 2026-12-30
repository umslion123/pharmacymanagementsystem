package com.fyp.pharmacy.exception;

/** The password was right, but an Admin has deactivated this account. */
public class AccountDisabledException extends RuntimeException {

    public AccountDisabledException() {
        super("This account has been deactivated. Please contact an administrator.");
    }
}

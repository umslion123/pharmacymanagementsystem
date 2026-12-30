package com.fyp.pharmacy.exception;

/** A unique value (such as a username or email) is already taken. Becomes HTTP 409. */
public class DuplicateResourceException extends RuntimeException {

    public DuplicateResourceException(String message) {
        super(message);
    }
}

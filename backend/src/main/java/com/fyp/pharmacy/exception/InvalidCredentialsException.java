package com.fyp.pharmacy.exception;

/** Wrong username/email or password. The message is deliberately vague. */
public class InvalidCredentialsException extends RuntimeException {

    public InvalidCredentialsException() {
        super("Invalid username or password");
    }
}

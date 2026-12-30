package com.fyp.pharmacy.exception;

/** The request is well-formed but breaks a rule of the system. Becomes HTTP 400 with the message. */
public class BusinessRuleException extends RuntimeException {

    public BusinessRuleException(String message) {
        super(message);
    }
}

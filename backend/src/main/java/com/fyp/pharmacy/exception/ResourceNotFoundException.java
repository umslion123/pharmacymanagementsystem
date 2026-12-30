package com.fyp.pharmacy.exception;

/** The record asked for does not exist (or was deleted). Becomes HTTP 404. */
public class ResourceNotFoundException extends RuntimeException {

    public ResourceNotFoundException(String message) {
        super(message);
    }
}

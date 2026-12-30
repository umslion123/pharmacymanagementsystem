package com.fyp.pharmacy.service;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fyp.pharmacy.exception.BusinessRuleException;
import org.junit.jupiter.api.Test;

class PasswordRulesTest {

    @Test
    void acceptsEightCharacters() {
        assertThatCode(() -> PasswordRules.validate("abcd1234")).doesNotThrowAnyException();
    }

    @Test
    void acceptsTheLongestAllowedPassword() {
        assertThatCode(() -> PasswordRules.validate("a".repeat(72))).doesNotThrowAnyException();
    }

    @Test
    void rejectsSevenCharacters() {
        assertThatThrownBy(() -> PasswordRules.validate("abcd123"))
                .isInstanceOf(BusinessRuleException.class)
                .hasMessage("Password must be 8 to 72 characters long");
    }

    @Test
    void rejectsMoreThan72Bytes() {
        assertThatThrownBy(() -> PasswordRules.validate("a".repeat(73)))
                .isInstanceOf(BusinessRuleException.class);
    }

    @Test
    void countsBytesNotLetters() {
        // 40 two-byte letters = 80 bytes: only 40 characters, but BCrypt would cut it off.
        assertThatThrownBy(() -> PasswordRules.validate("é".repeat(40)))
                .isInstanceOf(BusinessRuleException.class);
    }

    @Test
    void rejectsNull() {
        assertThatThrownBy(() -> PasswordRules.validate(null)).isInstanceOf(BusinessRuleException.class);
    }
}

package com.fyp.pharmacy.config;

import com.fyp.pharmacy.entity.Role;
import com.fyp.pharmacy.entity.User;
import com.fyp.pharmacy.repository.UserRepository;
import java.nio.charset.StandardCharsets;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

/**
 * Runs once at every startup. If the database has no admin yet, it creates the first one
 * from BOOTSTRAP_ADMIN_* settings. Nothing happens when an admin already exists.
 * The password is never written to the logs.
 */
@Component
public class AdminSeeder implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(AdminSeeder.class);

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final BootstrapAdminProperties properties;

    public AdminSeeder(UserRepository userRepository, PasswordEncoder passwordEncoder,
                       BootstrapAdminProperties properties) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.properties = properties;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (userRepository.existsByRoleAndDeletedAtIsNull(Role.ADMIN)) {
            return;
        }

        String password = properties.password();
        if (password == null || password.length() < 8
                || password.getBytes(StandardCharsets.UTF_8).length > 72) {
            log.warn("No admin account exists yet. Set BOOTSTRAP_ADMIN_PASSWORD (8 to 72 characters) "
                    + "in backend/.env and restart to create the first admin.");
            return;
        }

        User admin = new User();
        admin.setFullName(properties.fullName());
        admin.setUsername(properties.username());
        admin.setEmail(properties.email());
        admin.setPasswordHash(passwordEncoder.encode(password));
        admin.setRole(Role.ADMIN);
        admin.setActive(true);
        userRepository.save(admin);

        log.info("Created the first admin account '{}'. You can now remove BOOTSTRAP_ADMIN_PASSWORD from .env.",
                properties.username());
    }
}

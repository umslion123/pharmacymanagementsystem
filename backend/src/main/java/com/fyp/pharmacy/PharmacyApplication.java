package com.fyp.pharmacy;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

/**
 * Entry point of the backend. Spring Boot scans this package and every
 * sub-package (config, controller, service, ...) for components.
 * {@code @ConfigurationPropertiesScan} finds our settings classes in the config package.
 */
@SpringBootApplication
@ConfigurationPropertiesScan
public class PharmacyApplication {

    public static void main(String[] args) {
        SpringApplication.run(PharmacyApplication.class, args);
    }
}

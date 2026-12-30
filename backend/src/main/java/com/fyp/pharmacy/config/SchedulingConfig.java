package com.fyp.pharmacy.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/** Switches on @Scheduled methods (used for the 25-second keep-alive of the live stock stream). */
@Configuration
@EnableScheduling
public class SchedulingConfig {
}

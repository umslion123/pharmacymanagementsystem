package com.fyp.pharmacy.controller;

import com.fyp.pharmacy.dto.response.ActivityLogResponse;
import com.fyp.pharmacy.dto.response.AdminDashboardResponse;
import com.fyp.pharmacy.dto.response.PageResponse;
import com.fyp.pharmacy.service.ActivityLogService;
import com.fyp.pharmacy.service.AdminDashboardService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Dashboard numbers and the full activity log, for Admins only. */
@RestController
@RequestMapping("/api/admin")
public class AdminDashboardController {

    private final AdminDashboardService dashboardService;
    private final ActivityLogService activityLogService;

    public AdminDashboardController(AdminDashboardService dashboardService,
                                    ActivityLogService activityLogService) {
        this.dashboardService = dashboardService;
        this.activityLogService = activityLogService;
    }

    @GetMapping("/dashboard")
    public AdminDashboardResponse dashboard() {
        return dashboardService.load();
    }

    /** The whole activity log, newest first: ?page=0&size=20 */
    @GetMapping("/activity")
    public PageResponse<ActivityLogResponse> activity(
            @RequestParam(name = "page", defaultValue = "0") int page,
            @RequestParam(name = "size", defaultValue = "20") int size) {
        return activityLogService.list(page, size);
    }
}

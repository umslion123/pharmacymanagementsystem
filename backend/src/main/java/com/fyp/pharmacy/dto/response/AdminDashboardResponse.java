package com.fyp.pharmacy.dto.response;

import java.util.List;

/** Numbers for the Admin dashboard: users, stock health, today's sales and the latest activity. */
public record AdminDashboardResponse(
        long totalUsers,
        long activeUsers,
        long inactiveUsers,
        long adminCount,
        long pharmacistCount,
        StockSummaryResponse stock,
        SalesSummaryResponse todaySales,
        List<ActivityLogResponse> recentActivity) {
}

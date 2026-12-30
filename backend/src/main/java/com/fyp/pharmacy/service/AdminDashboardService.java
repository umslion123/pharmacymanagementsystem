package com.fyp.pharmacy.service;

import com.fyp.pharmacy.dto.response.AdminDashboardResponse;
import com.fyp.pharmacy.entity.Role;
import com.fyp.pharmacy.repository.UserRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Collects the numbers shown on the Admin dashboard. */
@Service
public class AdminDashboardService {

    private static final int RECENT_ACTIVITY_COUNT = 10;

    private final UserRepository userRepository;
    private final ActivityLogService activityLogService;
    private final StockService stockService;
    private final SaleService saleService;

    public AdminDashboardService(UserRepository userRepository, ActivityLogService activityLogService,
                                 StockService stockService, SaleService saleService) {
        this.userRepository = userRepository;
        this.activityLogService = activityLogService;
        this.stockService = stockService;
        this.saleService = saleService;
    }

    @Transactional(readOnly = true)
    public AdminDashboardResponse load() {
        long total = userRepository.countByDeletedAtIsNull();
        long active = userRepository.countByActiveAndDeletedAtIsNull(true);
        return new AdminDashboardResponse(
                total,
                active,
                total - active,
                userRepository.countByRoleAndDeletedAtIsNull(Role.ADMIN),
                userRepository.countByRoleAndDeletedAtIsNull(Role.PHARMACIST),
                stockService.summary(),
                saleService.todaySummary(),
                activityLogService.recent(RECENT_ACTIVITY_COUNT));
    }
}

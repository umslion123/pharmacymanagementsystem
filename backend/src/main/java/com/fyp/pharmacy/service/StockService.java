package com.fyp.pharmacy.service;

import com.fyp.pharmacy.config.StockProperties;
import com.fyp.pharmacy.dto.response.ExpiryAlertResponse;
import com.fyp.pharmacy.dto.response.MedicineResponse;
import com.fyp.pharmacy.dto.response.PageResponse;
import com.fyp.pharmacy.dto.response.StockSummaryResponse;
import com.fyp.pharmacy.repository.BatchRepository;
import com.fyp.pharmacy.repository.MedicineRepository;
import java.time.LocalDate;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Read-only stock reports: low stock, near expiry, expired, and the dashboard numbers. */
@Service
public class StockService {

    private static final int MAX_DAYS = 365;

    private final MedicineRepository medicineRepository;
    private final BatchRepository batchRepository;
    private final StockProperties stockProperties;

    public StockService(MedicineRepository medicineRepository, BatchRepository batchRepository,
                        StockProperties stockProperties) {
        this.medicineRepository = medicineRepository;
        this.batchRepository = batchRepository;
        this.stockProperties = stockProperties;
    }

    @Transactional(readOnly = true)
    public StockSummaryResponse summary() {
        LocalDate today = stockProperties.today();
        int days = stockProperties.nearExpiryDays();
        return new StockSummaryResponse(
                medicineRepository.countByActive(true),
                medicineRepository.countOutOfStock(today),
                medicineRepository.countLowStock(today),
                batchRepository.countByQuantityRemainingGreaterThanAndExpiryDateBetween(0, today, today.plusDays(days)),
                batchRepository.countByQuantityRemainingGreaterThanAndExpiryDateBefore(0, today),
                days);
    }

    @Transactional(readOnly = true)
    public PageResponse<MedicineResponse> lowStock(int page, int size) {
        return PageResponse.from(
                medicineRepository.findLowStock(stockProperties.today(), pageable(page, size)),
                MedicineResponse::fromRow);
    }

    /** Batches with stock that expire within "days" days (default: the configured near-expiry days). */
    @Transactional(readOnly = true)
    public PageResponse<ExpiryAlertResponse> nearExpiry(Integer days, int page, int size) {
        int window = days == null ? stockProperties.nearExpiryDays() : Math.min(Math.max(days, 1), MAX_DAYS);
        LocalDate today = stockProperties.today();
        return PageResponse.from(
                batchRepository.findExpiringBetween(today, today.plusDays(window), pageable(page, size)),
                row -> ExpiryAlertResponse.fromRow(row, today, window));
    }

    /** Batches that are past their expiry date but still hold stock: these must be taken off the shelf. */
    @Transactional(readOnly = true)
    public PageResponse<ExpiryAlertResponse> expired(int page, int size) {
        LocalDate today = stockProperties.today();
        int nearDays = stockProperties.nearExpiryDays();
        return PageResponse.from(
                batchRepository.findExpired(today, pageable(page, size)),
                row -> ExpiryAlertResponse.fromRow(row, today, nearDays));
    }

    private static Pageable pageable(int page, int size) {
        return PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100));
    }
}

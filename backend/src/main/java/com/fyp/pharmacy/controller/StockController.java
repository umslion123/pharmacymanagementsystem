package com.fyp.pharmacy.controller;

import com.fyp.pharmacy.dto.response.ExpiryAlertResponse;
import com.fyp.pharmacy.dto.response.MedicineResponse;
import com.fyp.pharmacy.dto.response.PageResponse;
import com.fyp.pharmacy.dto.response.StockSummaryResponse;
import com.fyp.pharmacy.realtime.StockEventHub;
import com.fyp.pharmacy.service.StockService;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/** Read-only stock reports for Pharmacists. */
@RestController
@RequestMapping("/api/pharmacist/stock")
public class StockController {

    private final StockService stockService;
    private final StockEventHub stockEventHub;

    public StockController(StockService stockService, StockEventHub stockEventHub) {
        this.stockService = stockService;
        this.stockEventHub = stockEventHub;
    }

    /**
     * Live stock updates (Server-Sent Events). Keeps the connection open and sends a
     * "stock-changed" event whenever a sale, delivery or correction changes stock; the page then
     * reloads its numbers. A browser's EventSource cannot send the login header, so the frontend
     * reads this stream with fetch() instead (see README).
     */
    @GetMapping(path = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter stream() {
        return stockEventHub.subscribe();
    }

    /** Numbers for the pharmacist dashboard. */
    @GetMapping("/summary")
    public StockSummaryResponse summary() {
        return stockService.summary();
    }

    /** Medicines at or below their reorder level (including those with nothing left). */
    @GetMapping("/low")
    public PageResponse<MedicineResponse> lowStock(
            @RequestParam(name = "page", defaultValue = "0") int page,
            @RequestParam(name = "size", defaultValue = "20") int size) {
        return stockService.lowStock(page, size);
    }

    /** Batches that expire soon. ?days=30 overrides the default window (app.stock.near-expiry-days). */
    @GetMapping("/near-expiry")
    public PageResponse<ExpiryAlertResponse> nearExpiry(
            @RequestParam(name = "days", required = false) Integer days,
            @RequestParam(name = "page", defaultValue = "0") int page,
            @RequestParam(name = "size", defaultValue = "20") int size) {
        return stockService.nearExpiry(days, page, size);
    }

    /** Batches already past their expiry date that still hold stock. */
    @GetMapping("/expired")
    public PageResponse<ExpiryAlertResponse> expired(
            @RequestParam(name = "page", defaultValue = "0") int page,
            @RequestParam(name = "size", defaultValue = "20") int size) {
        return stockService.expired(page, size);
    }
}

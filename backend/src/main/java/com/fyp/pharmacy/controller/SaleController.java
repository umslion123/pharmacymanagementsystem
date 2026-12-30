package com.fyp.pharmacy.controller;

import com.fyp.pharmacy.dto.request.CreateSaleRequest;
import com.fyp.pharmacy.dto.response.PageResponse;
import com.fyp.pharmacy.dto.response.SaleResponse;
import com.fyp.pharmacy.dto.response.SaleSummaryResponse;
import com.fyp.pharmacy.dto.response.SalesSummaryResponse;
import com.fyp.pharmacy.security.CurrentUser;
import com.fyp.pharmacy.service.InvoicePdfService;
import com.fyp.pharmacy.service.SaleService;
import jakarta.validation.Valid;
import java.time.LocalDate;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Selling and bill history, for Pharmacists. */
@RestController
@RequestMapping("/api/pharmacist/sales")
public class SaleController {

    private final SaleService saleService;
    private final InvoicePdfService invoicePdfService;

    public SaleController(SaleService saleService, InvoicePdfService invoicePdfService) {
        this.saleService = saleService;
        this.invoicePdfService = invoicePdfService;
    }

    /** Complete a sale. Returns the saved bill. */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public SaleResponse create(@Valid @RequestBody CreateSaleRequest request, Authentication authentication) {
        return saleService.create(request, CurrentUser.id(authentication));
    }

    /** Bill history. All parameters are optional: ?search=INV-2026&from=2026-12-01&to=2026-12-31&page=0&size=20 */
    @GetMapping
    public PageResponse<SaleSummaryResponse> list(
            @RequestParam(name = "search", required = false) String search,
            @RequestParam(name = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(name = "to", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(name = "page", defaultValue = "0") int page,
            @RequestParam(name = "size", defaultValue = "20") int size) {
        return saleService.list(search, from, to, page, size);
    }

    /** Today's number of bills and money taken. */
    @GetMapping("/today")
    public SalesSummaryResponse today() {
        return saleService.todaySummary();
    }

    @GetMapping("/{id}")
    public SaleResponse get(@PathVariable("id") long id) {
        return saleService.get(id);
    }

    /** The bill as a PDF invoice (A4). Open it from the frontend with fetch() and the login header. */
    @GetMapping("/{id}/invoice")
    public ResponseEntity<byte[]> invoice(@PathVariable("id") long id) {
        InvoicePdfService.InvoicePdf pdf = invoicePdfService.forSale(id);
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_PDF)
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.inline().filename(pdf.fileName()).build().toString())
                .body(pdf.bytes());
    }
}

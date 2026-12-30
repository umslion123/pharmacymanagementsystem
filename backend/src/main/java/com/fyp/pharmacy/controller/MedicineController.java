package com.fyp.pharmacy.controller;

import com.fyp.pharmacy.dto.request.MedicineRequest;
import com.fyp.pharmacy.dto.request.ReceiveBatchRequest;
import com.fyp.pharmacy.dto.response.BatchResponse;
import com.fyp.pharmacy.dto.response.MedicineDetailResponse;
import com.fyp.pharmacy.dto.response.MedicineResponse;
import com.fyp.pharmacy.dto.response.PageResponse;
import com.fyp.pharmacy.entity.DosageForm;
import com.fyp.pharmacy.security.CurrentUser;
import com.fyp.pharmacy.service.BatchService;
import com.fyp.pharmacy.service.MedicineService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Medicines and their batches, for Pharmacists. SecurityConfig limits /api/pharmacist/** to the PHARMACIST role. */
@RestController
@RequestMapping("/api/pharmacist/medicines")
public class MedicineController {

    private final MedicineService medicineService;
    private final BatchService batchService;

    public MedicineController(MedicineService medicineService, BatchService batchService) {
        this.medicineService = medicineService;
        this.batchService = batchService;
    }

    /** List and search. All parameters are optional: ?search=para&dosageForm=TABLET&active=true&page=0&size=20 */
    @GetMapping
    public PageResponse<MedicineResponse> list(
            @RequestParam(name = "search", required = false) String search,
            @RequestParam(name = "dosageForm", required = false) DosageForm dosageForm,
            @RequestParam(name = "active", required = false) Boolean active,
            @RequestParam(name = "page", defaultValue = "0") int page,
            @RequestParam(name = "size", defaultValue = "20") int size) {
        return medicineService.list(search, dosageForm, active, page, size);
    }

    /** Barcode scan lookup: GET /api/pharmacist/medicines/by-barcode?code=8901234567890 */
    @GetMapping("/by-barcode")
    public MedicineResponse getByBarcode(@RequestParam(name = "code") String code) {
        return medicineService.getByBarcode(code);
    }

    @GetMapping("/{id}")
    public MedicineDetailResponse get(@PathVariable("id") long id) {
        return medicineService.get(id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public MedicineResponse create(@Valid @RequestBody MedicineRequest request, Authentication authentication) {
        return medicineService.create(request, CurrentUser.id(authentication));
    }

    @PutMapping("/{id}")
    public MedicineResponse update(@PathVariable("id") long id,
                                   @Valid @RequestBody MedicineRequest request,
                                   Authentication authentication) {
        return medicineService.update(id, request, CurrentUser.id(authentication));
    }

    /** Allowed only for a medicine that never had stock. Otherwise discontinue it with PUT (active=false). */
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable("id") long id, Authentication authentication) {
        medicineService.delete(id, CurrentUser.id(authentication));
    }

    @GetMapping("/{id}/batches")
    public List<BatchResponse> listBatches(@PathVariable("id") long id) {
        return batchService.listForMedicine(id);
    }

    /** New stock arrives. */
    @PostMapping("/{id}/batches")
    @ResponseStatus(HttpStatus.CREATED)
    public BatchResponse receiveBatch(@PathVariable("id") long id,
                                      @Valid @RequestBody ReceiveBatchRequest request,
                                      Authentication authentication) {
        return batchService.receive(id, request, CurrentUser.id(authentication));
    }
}

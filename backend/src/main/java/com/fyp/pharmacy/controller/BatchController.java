package com.fyp.pharmacy.controller;

import com.fyp.pharmacy.dto.request.UpdateBatchRequest;
import com.fyp.pharmacy.dto.response.BatchResponse;
import com.fyp.pharmacy.security.CurrentUser;
import com.fyp.pharmacy.service.BatchService;
import jakarta.validation.Valid;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Corrections to an existing batch. New batches are received through MedicineController. */
@RestController
@RequestMapping("/api/pharmacist/batches")
public class BatchController {

    private final BatchService batchService;

    public BatchController(BatchService batchService) {
        this.batchService = batchService;
    }

    @PutMapping("/{id}")
    public BatchResponse update(@PathVariable("id") long id,
                                @Valid @RequestBody UpdateBatchRequest request,
                                Authentication authentication) {
        return batchService.update(id, request, CurrentUser.id(authentication));
    }
}

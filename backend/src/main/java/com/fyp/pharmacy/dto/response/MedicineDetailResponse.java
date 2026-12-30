package com.fyp.pharmacy.dto.response;

import java.util.List;

/** One medicine with all of its batches (earliest expiry first). */
public record MedicineDetailResponse(MedicineResponse medicine, List<BatchResponse> batches) {
}

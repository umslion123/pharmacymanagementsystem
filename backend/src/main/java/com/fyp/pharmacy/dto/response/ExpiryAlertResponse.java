package com.fyp.pharmacy.dto.response;

import com.fyp.pharmacy.entity.Batch;
import com.fyp.pharmacy.entity.DosageForm;
import com.fyp.pharmacy.entity.Medicine;
import java.time.LocalDate;

/** One row of the near-expiry and expired lists: a batch together with the medicine it belongs to. */
public record ExpiryAlertResponse(
        Long medicineId,
        String medicineName,
        String genericName,
        DosageForm dosageForm,
        String strength,
        BatchResponse batch) {

    /** Builds a response from one row of [Batch, Medicine] returned by the repository. */
    public static ExpiryAlertResponse fromRow(Object[] row, LocalDate today, int nearExpiryDays) {
        Batch batch = (Batch) row[0];
        Medicine medicine = (Medicine) row[1];
        return new ExpiryAlertResponse(medicine.getId(), medicine.getName(), medicine.getGenericName(),
                medicine.getDosageForm(), medicine.getStrength(),
                BatchResponse.from(batch, today, nearExpiryDays));
    }
}

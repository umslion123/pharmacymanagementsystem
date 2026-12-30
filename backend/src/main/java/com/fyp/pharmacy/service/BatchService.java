package com.fyp.pharmacy.service;

import com.fyp.pharmacy.config.StockProperties;
import com.fyp.pharmacy.dto.request.ReceiveBatchRequest;
import com.fyp.pharmacy.dto.request.UpdateBatchRequest;
import com.fyp.pharmacy.dto.response.BatchResponse;
import com.fyp.pharmacy.entity.ActivityAction;
import com.fyp.pharmacy.entity.Batch;
import com.fyp.pharmacy.entity.Medicine;
import com.fyp.pharmacy.exception.BusinessRuleException;
import com.fyp.pharmacy.exception.DuplicateResourceException;
import com.fyp.pharmacy.exception.ResourceNotFoundException;
import com.fyp.pharmacy.realtime.StockChangeReason;
import com.fyp.pharmacy.realtime.StockChangedEvent;
import com.fyp.pharmacy.repository.BatchRepository;
import com.fyp.pharmacy.repository.MedicineRepository;
import java.time.LocalDate;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Receiving new stock and correcting existing batches. Batch numbers are stored in upper case
 * ("ab123" and "AB123" are the same batch). Every change is written to the activity log.
 */
@Service
public class BatchService {

    private static final String ENTITY_TYPE = "BATCH";

    private final BatchRepository batchRepository;
    private final MedicineRepository medicineRepository;
    private final ActivityLogService activityLogService;
    private final StockProperties stockProperties;
    private final ApplicationEventPublisher events;

    public BatchService(BatchRepository batchRepository, MedicineRepository medicineRepository,
                        ActivityLogService activityLogService, StockProperties stockProperties,
                        ApplicationEventPublisher events) {
        this.batchRepository = batchRepository;
        this.medicineRepository = medicineRepository;
        this.activityLogService = activityLogService;
        this.stockProperties = stockProperties;
        this.events = events;
    }

    @Transactional(readOnly = true)
    public List<BatchResponse> listForMedicine(long medicineId) {
        getMedicine(medicineId);
        LocalDate today = stockProperties.today();
        int nearDays = stockProperties.nearExpiryDays();
        return batchRepository.findByMedicineIdOrderByExpiryDateAscIdAsc(medicineId).stream()
                .map(batch -> BatchResponse.from(batch, today, nearDays))
                .toList();
    }

    /** New stock arrives: creates a batch whose remaining quantity equals the quantity received. */
    @Transactional
    public BatchResponse receive(long medicineId, ReceiveBatchRequest request, long actorId) {
        Medicine medicine = getMedicine(medicineId);
        if (!medicine.isActive()) {
            throw new BusinessRuleException("This medicine is discontinued. Reactivate it before receiving stock.");
        }

        LocalDate today = stockProperties.today();
        if (request.expiryDate().isBefore(today)) {
            throw new BusinessRuleException("This stock has already expired and cannot be received");
        }
        checkDates(request.manufactureDate(), request.expiryDate(), today);

        String batchNumber = normalize(request.batchNumber());
        if (batchRepository.existsByMedicineIdAndBatchNumber(medicineId, batchNumber)) {
            throw new DuplicateResourceException(
                    "Batch '" + batchNumber + "' already exists for this medicine. Edit that batch instead.");
        }

        Batch batch = new Batch();
        batch.setMedicineId(medicineId);
        batch.setBatchNumber(batchNumber);
        batch.setManufactureDate(request.manufactureDate());
        batch.setExpiryDate(request.expiryDate());
        batch.setQuantityReceived(request.quantity());
        batch.setQuantityRemaining(request.quantity());
        batch.setPurchasePrice(request.purchasePrice());
        batch.setReceivedBy(actorId);
        Batch saved = batchRepository.saveAndFlush(batch);

        activityLogService.log(actorId, ActivityAction.BATCH_RECEIVED, ENTITY_TYPE, saved.getId(),
                "Received " + saved.getQuantityReceived() + " units of '" + MedicineService.describe(medicine)
                        + "', batch " + batchNumber + " (expires " + saved.getExpiryDate() + ")");
        events.publishEvent(new StockChangedEvent(Set.of(medicineId), StockChangeReason.BATCH_RECEIVED));
        return BatchResponse.from(saved, today, stockProperties.nearExpiryDays());
    }

    /**
     * Corrects a batch. The values sent are the corrected ones. Quantity remaining can never be
     * more than quantity received. (Old expiry dates may be edited, so there is no future-date rule here.)
     */
    @Transactional
    public BatchResponse update(long batchId, UpdateBatchRequest request, long actorId) {
        Batch batch = batchRepository.findById(batchId)
                .orElseThrow(() -> new ResourceNotFoundException("Batch not found"));
        Medicine medicine = getMedicine(batch.getMedicineId());

        if (request.quantityRemaining() > request.quantityReceived()) {
            throw new BusinessRuleException("Quantity remaining cannot be more than quantity received");
        }
        LocalDate today = stockProperties.today();
        checkDates(request.manufactureDate(), request.expiryDate(), today);

        String batchNumber = normalize(request.batchNumber());
        if (batchRepository.existsByMedicineIdAndBatchNumberAndIdNot(batch.getMedicineId(), batchNumber, batchId)) {
            throw new DuplicateResourceException("Batch '" + batchNumber + "' already exists for this medicine");
        }

        int oldRemaining = batch.getQuantityRemaining();
        batch.setBatchNumber(batchNumber);
        batch.setManufactureDate(request.manufactureDate());
        batch.setExpiryDate(request.expiryDate());
        batch.setQuantityReceived(request.quantityReceived());
        batch.setQuantityRemaining(request.quantityRemaining());
        batch.setPurchasePrice(request.purchasePrice());
        Batch saved = batchRepository.saveAndFlush(batch);

        String stockNote = oldRemaining != saved.getQuantityRemaining()
                ? " (stock " + oldRemaining + " -> " + saved.getQuantityRemaining() + ")"
                : "";
        activityLogService.log(actorId, ActivityAction.BATCH_UPDATED, ENTITY_TYPE, batchId,
                "Updated batch " + batchNumber + " of '" + MedicineService.describe(medicine) + "'" + stockNote);
        events.publishEvent(new StockChangedEvent(Set.of(batch.getMedicineId()), StockChangeReason.BATCH_UPDATED));
        return BatchResponse.from(saved, today, stockProperties.nearExpiryDays());
    }

    private Medicine getMedicine(long id) {
        return medicineRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Medicine not found"));
    }

    private static void checkDates(LocalDate manufactureDate, LocalDate expiryDate, LocalDate today) {
        if (manufactureDate != null) {
            if (manufactureDate.isAfter(today)) {
                throw new BusinessRuleException("Manufacture date cannot be in the future");
            }
            if (!expiryDate.isAfter(manufactureDate)) {
                throw new BusinessRuleException("Expiry date must be after the manufacture date");
            }
        }
    }

    private static String normalize(String batchNumber) {
        return batchNumber.trim().toUpperCase(Locale.ROOT);
    }
}

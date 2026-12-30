package com.fyp.pharmacy.service;

import com.fyp.pharmacy.config.StockProperties;
import com.fyp.pharmacy.dto.request.MedicineRequest;
import com.fyp.pharmacy.dto.response.BatchResponse;
import com.fyp.pharmacy.dto.response.MedicineDetailResponse;
import com.fyp.pharmacy.dto.response.MedicineResponse;
import com.fyp.pharmacy.dto.response.PageResponse;
import com.fyp.pharmacy.entity.ActivityAction;
import com.fyp.pharmacy.entity.DosageForm;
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
import java.util.Set;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Everything a Pharmacist can do to the medicine catalogue. Each method that changes data
 * also writes an activity-log entry, in the same transaction.
 */
@Service
public class MedicineService {

    private static final String ENTITY_TYPE = "MEDICINE";

    private final MedicineRepository medicineRepository;
    private final BatchRepository batchRepository;
    private final ActivityLogService activityLogService;
    private final StockProperties stockProperties;
    private final ApplicationEventPublisher events;

    public MedicineService(MedicineRepository medicineRepository, BatchRepository batchRepository,
                           ActivityLogService activityLogService, StockProperties stockProperties,
                           ApplicationEventPublisher events) {
        this.medicineRepository = medicineRepository;
        this.batchRepository = batchRepository;
        this.activityLogService = activityLogService;
        this.stockProperties = stockProperties;
        this.events = events;
    }

    @Transactional(readOnly = true)
    public PageResponse<MedicineResponse> list(String search, DosageForm form, Boolean active, int page, int size) {
        int safeSize = Math.min(Math.max(size, 1), 100);
        int safePage = Math.max(page, 0);
        LocalDate today = stockProperties.today();
        return PageResponse.from(
                medicineRepository.search(search, form, active, today, PageRequest.of(safePage, safeSize)),
                MedicineResponse::fromRow);
    }

    /** One medicine with its batches, earliest expiry first. */
    @Transactional(readOnly = true)
    public MedicineDetailResponse get(long id) {
        Medicine medicine = getExisting(id);
        LocalDate today = stockProperties.today();
        int nearDays = stockProperties.nearExpiryDays();
        List<BatchResponse> batches = batchRepository.findByMedicineIdOrderByExpiryDateAscIdAsc(id).stream()
                .map(batch -> BatchResponse.from(batch, today, nearDays))
                .toList();
        long available = batchRepository.availableStock(id, today);
        return new MedicineDetailResponse(MedicineResponse.from(medicine, available), batches);
    }

    /** For barcode scanning: finds the one medicine that has this barcode. */
    @Transactional(readOnly = true)
    public MedicineResponse getByBarcode(String barcode) {
        String code = blankToNull(barcode);
        if (code == null) {
            throw new BusinessRuleException("Barcode is required");
        }
        Medicine medicine = medicineRepository.findByBarcode(code)
                .orElseThrow(() -> new ResourceNotFoundException("No medicine has this barcode"));
        return MedicineResponse.from(medicine, batchRepository.availableStock(medicine.getId(), stockProperties.today()));
    }

    @Transactional
    public MedicineResponse create(MedicineRequest request, long actorId) {
        String barcode = blankToNull(request.barcode());
        if (barcode != null && medicineRepository.existsByBarcode(barcode)) {
            throw new DuplicateResourceException("Another medicine already uses this barcode");
        }

        Medicine medicine = new Medicine();
        apply(medicine, request, barcode);
        medicine.setActive(true);
        Medicine saved = medicineRepository.saveAndFlush(medicine);

        activityLogService.log(actorId, ActivityAction.MEDICINE_ADDED, ENTITY_TYPE, saved.getId(),
                "Added medicine '" + describe(saved) + "'");
        events.publishEvent(new StockChangedEvent(Set.of(saved.getId()), StockChangeReason.MEDICINE_CHANGED));
        return MedicineResponse.from(saved, 0);
    }

    @Transactional
    public MedicineResponse update(long id, MedicineRequest request, long actorId) {
        Medicine medicine = getExisting(id);
        String barcode = blankToNull(request.barcode());
        if (barcode != null && medicineRepository.existsByBarcodeAndIdNot(barcode, id)) {
            throw new DuplicateResourceException("Another medicine already uses this barcode");
        }

        var oldPrice = medicine.getSellingPrice();
        boolean wasActive = medicine.isActive();
        apply(medicine, request, barcode);
        if (request.active() != null) {
            medicine.setActive(request.active());
        }
        Medicine saved = medicineRepository.saveAndFlush(medicine);

        if (wasActive != saved.isActive()) {
            activityLogService.log(actorId,
                    saved.isActive() ? ActivityAction.MEDICINE_REACTIVATED : ActivityAction.MEDICINE_DISCONTINUED,
                    ENTITY_TYPE, id,
                    (saved.isActive() ? "Reactivated" : "Discontinued") + " medicine '" + describe(saved) + "'");
        } else {
            String priceNote = oldPrice.compareTo(saved.getSellingPrice()) != 0
                    ? " (price " + oldPrice.toPlainString() + " -> " + saved.getSellingPrice().toPlainString() + ")"
                    : "";
            activityLogService.log(actorId, ActivityAction.MEDICINE_UPDATED, ENTITY_TYPE, id,
                    "Updated medicine '" + describe(saved) + "'" + priceNote);
        }
        events.publishEvent(new StockChangedEvent(Set.of(id), StockChangeReason.MEDICINE_CHANGED));
        return MedicineResponse.from(saved, batchRepository.availableStock(id, stockProperties.today()));
    }

    /**
     * Only a medicine that never had any stock can be deleted (for example one added by mistake).
     * Otherwise old bills and stock records depend on it, so discontinue it instead.
     */
    @Transactional
    public void delete(long id, long actorId) {
        Medicine medicine = getExisting(id);
        if (batchRepository.countByMedicineId(id) > 0) {
            throw new BusinessRuleException(
                    "This medicine has stock records, so it cannot be deleted. Discontinue it instead.");
        }
        medicineRepository.delete(medicine);
        medicineRepository.flush();
        activityLogService.log(actorId, ActivityAction.MEDICINE_DELETED, ENTITY_TYPE, id,
                "Deleted medicine '" + describe(medicine) + "'");
        events.publishEvent(new StockChangedEvent(Set.of(id), StockChangeReason.MEDICINE_CHANGED));
    }

    private Medicine getExisting(long id) {
        return medicineRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Medicine not found"));
    }

    private static void apply(Medicine medicine, MedicineRequest request, String barcode) {
        medicine.setName(request.name().trim());
        medicine.setGenericName(blankToNull(request.genericName()));
        medicine.setManufacturer(blankToNull(request.manufacturer()));
        medicine.setBarcode(barcode);
        medicine.setDosageForm(request.dosageForm());
        medicine.setStrength(blankToNull(request.strength()));
        medicine.setSellingPrice(request.sellingPrice());
        medicine.setReorderLevel(request.reorderLevel());
    }

    /** "Panadol 500 mg" - the name with its strength, for log messages. */
    static String describe(Medicine medicine) {
        return medicine.getStrength() == null
                ? medicine.getName()
                : medicine.getName() + " " + medicine.getStrength();
    }

    private static String blankToNull(String value) {
        return (value == null || value.isBlank()) ? null : value.trim();
    }
}

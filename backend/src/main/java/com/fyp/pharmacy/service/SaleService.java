package com.fyp.pharmacy.service;

import com.fyp.pharmacy.config.StockProperties;
import com.fyp.pharmacy.dto.request.CreateSaleRequest;
import com.fyp.pharmacy.dto.request.SaleItemRequest;
import com.fyp.pharmacy.dto.response.PageResponse;
import com.fyp.pharmacy.dto.response.SaleItemResponse;
import com.fyp.pharmacy.dto.response.SaleResponse;
import com.fyp.pharmacy.dto.response.SaleSummaryResponse;
import com.fyp.pharmacy.dto.response.SalesSummaryResponse;
import com.fyp.pharmacy.entity.ActivityAction;
import com.fyp.pharmacy.entity.Batch;
import com.fyp.pharmacy.entity.Medicine;
import com.fyp.pharmacy.entity.Sale;
import com.fyp.pharmacy.entity.SaleItem;
import com.fyp.pharmacy.entity.User;
import com.fyp.pharmacy.exception.BusinessRuleException;
import com.fyp.pharmacy.exception.ResourceNotFoundException;
import com.fyp.pharmacy.realtime.StockChangeReason;
import com.fyp.pharmacy.realtime.StockChangedEvent;
import com.fyp.pharmacy.repository.BatchRepository;
import com.fyp.pharmacy.repository.MedicineRepository;
import com.fyp.pharmacy.repository.SaleItemRepository;
import com.fyp.pharmacy.repository.SaleRepository;
import com.fyp.pharmacy.repository.UserRepository;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Selling medicines and looking up bills.
 *
 * A sale is one transaction: either the whole bill is saved and all stock is reduced, or nothing
 * changes. The server decides everything that matters: it takes the price from the database,
 * picks the batches (earliest expiry first, expired batches never) and locks them while it works,
 * so two cashiers can never sell the same last box.
 */
@Service
public class SaleService {

    private static final String ENTITY_TYPE = "SALE";
    private static final int MAX_NAME_LENGTH = 150;
    private static final DateTimeFormatter INVOICE_DATE = DateTimeFormatter.ofPattern("yyyyMMdd", Locale.ROOT);
    private static final Instant FAR_PAST = Instant.EPOCH;
    private static final Instant FAR_FUTURE = Instant.parse("3000-01-01T00:00:00Z");

    private final SaleRepository saleRepository;
    private final SaleItemRepository saleItemRepository;
    private final MedicineRepository medicineRepository;
    private final BatchRepository batchRepository;
    private final UserRepository userRepository;
    private final ActivityLogService activityLogService;
    private final StockProperties stockProperties;
    private final ApplicationEventPublisher events;

    public SaleService(SaleRepository saleRepository, SaleItemRepository saleItemRepository,
                       MedicineRepository medicineRepository, BatchRepository batchRepository,
                       UserRepository userRepository, ActivityLogService activityLogService,
                       StockProperties stockProperties, ApplicationEventPublisher events) {
        this.saleRepository = saleRepository;
        this.saleItemRepository = saleItemRepository;
        this.medicineRepository = medicineRepository;
        this.batchRepository = batchRepository;
        this.userRepository = userRepository;
        this.activityLogService = activityLogService;
        this.stockProperties = stockProperties;
        this.events = events;
    }

    @Transactional
    public SaleResponse create(CreateSaleRequest request, long actorId) {
        LocalDate today = stockProperties.today();

        // 1. The same medicine may appear on several lines: add the quantities together.
        Map<Long, Integer> wanted = new LinkedHashMap<>();
        for (SaleItemRequest item : request.items()) {
            wanted.merge(item.medicineId(), item.quantity(), Integer::sum);
        }

        // 2. Check each medicine and take its stock. Medicines are handled in id order, so two
        //    sales running at the same time lock their batches in the same order (no deadlock).
        Map<Long, Medicine> medicines = new HashMap<>();
        Map<Long, List<FefoAllocator.Allocation>> allocations = new HashMap<>();
        for (Long medicineId : new TreeSet<>(wanted.keySet())) {
            Medicine medicine = medicineRepository.findById(medicineId)
                    .orElseThrow(() -> new ResourceNotFoundException("Medicine " + medicineId + " not found"));
            if (!medicine.isActive()) {
                throw new BusinessRuleException(
                        "'" + MedicineService.describe(medicine) + "' is discontinued and cannot be sold");
            }
            int needed = wanted.get(medicineId);
            List<Batch> batches = batchRepository.findSellableForUpdate(medicineId, today);
            long available = FefoAllocator.available(batches);
            if (available < needed) {
                throw new BusinessRuleException("Not enough stock for '" + MedicineService.describe(medicine)
                        + "': requested " + needed + ", available " + available);
            }
            medicines.put(medicineId, medicine);
            allocations.put(medicineId, FefoAllocator.allocate(batches, needed));
        }

        // 3. Build the bill lines in the order the cashier entered them.
        List<SaleItem> items = new ArrayList<>();
        BigDecimal subtotal = BigDecimal.ZERO;
        for (Long medicineId : wanted.keySet()) {
            Medicine medicine = medicines.get(medicineId);
            for (FefoAllocator.Allocation allocation : allocations.get(medicineId)) {
                BigDecimal unitPrice = medicine.getSellingPrice();
                BigDecimal lineTotal = unitPrice.multiply(BigDecimal.valueOf(allocation.quantity()));

                SaleItem item = new SaleItem();
                item.setMedicineId(medicineId);
                item.setBatchId(allocation.batch().getId());
                item.setMedicineName(snapshotName(medicine));
                item.setQuantity(allocation.quantity());
                item.setUnitPrice(unitPrice);
                item.setLineTotal(lineTotal);
                items.add(item);
                subtotal = subtotal.add(lineTotal);
            }
        }

        BigDecimal discount = request.discountAmount() == null
                ? BigDecimal.ZERO
                : request.discountAmount();
        if (discount.compareTo(subtotal) > 0) {
            throw new BusinessRuleException("Discount cannot be more than the bill subtotal (" + subtotal.toPlainString() + ")");
        }

        // 4. Save the bill. The numbers are written with 2 decimals, as the database stores them.
        Sale sale = new Sale();
        sale.setInvoiceNumber("INV-" + today.format(INVOICE_DATE) + "-"
                + String.format(Locale.ROOT, "%06d", saleRepository.nextInvoiceSequence()));
        sale.setPharmacistId(actorId);
        sale.setCustomerName(blankToNull(request.customerName()));
        sale.setSubtotal(subtotal.setScale(2));
        sale.setDiscountAmount(discount.setScale(2));
        sale.setTotalAmount(subtotal.subtract(discount).setScale(2));
        sale.setPaymentMethod(request.paymentMethod());
        Sale saved = saleRepository.save(sale);

        for (SaleItem item : items) {
            item.setSaleId(saved.getId());
        }
        List<SaleItem> savedItems = saleItemRepository.saveAll(items);
        saleRepository.flush(); // also writes the reduced batch quantities

        int units = savedItems.stream().mapToInt(SaleItem::getQuantity).sum();
        activityLogService.log(actorId, ActivityAction.SALE_COMPLETED, ENTITY_TYPE, saved.getId(),
                "Sold " + units + " units, total " + saved.getTotalAmount().toPlainString()
                        + " (" + saved.getInvoiceNumber() + ")");
        events.publishEvent(new StockChangedEvent(Set.copyOf(wanted.keySet()), StockChangeReason.SALE));
        return toResponse(saved, savedItems);
    }

    @Transactional(readOnly = true)
    public SaleResponse get(long id) {
        Sale sale = saleRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Bill not found"));
        return toResponse(sale, saleItemRepository.findBySaleIdOrderByIdAsc(id));
    }

    /**
     * Bill history, newest first. search matches the invoice number or customer name.
     * from and to are days (inclusive) in the pharmacy's time zone; both are optional.
     */
    @Transactional(readOnly = true)
    public PageResponse<SaleSummaryResponse> list(String search, LocalDate from, LocalDate to, int page, int size) {
        if (from != null && to != null && from.isAfter(to)) {
            throw new BusinessRuleException("'from' date cannot be after 'to' date");
        }
        Instant start = from == null ? FAR_PAST : from.atStartOfDay(stockProperties.zoneId()).toInstant();
        Instant end = to == null ? FAR_FUTURE : to.plusDays(1).atStartOfDay(stockProperties.zoneId()).toInstant();
        String pattern = (search == null || search.isBlank())
                ? "%"
                : "%" + search.trim().toLowerCase(Locale.ROOT) + "%";
        int safeSize = Math.min(Math.max(size, 1), 100);
        return PageResponse.from(
                saleRepository.search(pattern, start, end, PageRequest.of(Math.max(page, 0), safeSize)),
                SaleSummaryResponse::fromRow);
    }

    /** Number of bills and money taken today. */
    @Transactional(readOnly = true)
    public SalesSummaryResponse todaySummary() {
        LocalDate today = stockProperties.today();
        Instant start = today.atStartOfDay(stockProperties.zoneId()).toInstant();
        Instant end = today.plusDays(1).atStartOfDay(stockProperties.zoneId()).toInstant();
        BigDecimal revenue = saleRepository.sumTotalBetween(start, end);
        return new SalesSummaryResponse(today, saleRepository.countBetween(start, end),
                revenue == null ? BigDecimal.ZERO.setScale(2) : revenue);
    }

    private SaleResponse toResponse(Sale sale, List<SaleItem> items) {
        List<Long> batchIds = items.stream().map(SaleItem::getBatchId).distinct().toList();
        Map<Long, Batch> batches = new HashMap<>();
        for (Batch batch : batchRepository.findAllById(batchIds)) {
            batches.put(batch.getId(), batch);
        }
        List<SaleItemResponse> lines = items.stream().map(item -> {
            Batch batch = batches.get(item.getBatchId());
            return new SaleItemResponse(item.getId(), item.getMedicineId(), item.getBatchId(),
                    batch == null ? null : batch.getBatchNumber(),
                    batch == null ? null : batch.getExpiryDate(),
                    item.getMedicineName(), item.getQuantity(), item.getUnitPrice(), item.getLineTotal());
        }).toList();

        String pharmacistName = userRepository.findById(sale.getPharmacistId())
                .map(User::getFullName)
                .orElse(null);
        return new SaleResponse(sale.getId(), sale.getInvoiceNumber(), sale.getPharmacistId(), pharmacistName,
                sale.getCustomerName(), sale.getSubtotal(), sale.getDiscountAmount(), sale.getTotalAmount(),
                sale.getPaymentMethod(), sale.getSoldAt(), lines);
    }

    /** The name copied onto the bill: "Panadol 500 mg", cut to the column size if needed. */
    private static String snapshotName(Medicine medicine) {
        String name = MedicineService.describe(medicine);
        return name.length() > MAX_NAME_LENGTH ? name.substring(0, MAX_NAME_LENGTH) : name;
    }

    private static String blankToNull(String value) {
        return (value == null || value.isBlank()) ? null : value.trim();
    }
}

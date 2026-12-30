package com.fyp.pharmacy.repository;

import com.fyp.pharmacy.entity.DosageForm;
import com.fyp.pharmacy.entity.Medicine;
import java.time.LocalDate;
import java.util.Locale;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/**
 * Database access for medicines.
 *
 * "Available stock" everywhere below = the sum of quantityRemaining over the medicine's batches
 * that are NOT expired (expiryDate on or after :today). Expired stock cannot be sold, so it
 * does not count. Queries that return stock give rows of [Medicine, Long availableStock].
 */
public interface MedicineRepository extends JpaRepository<Medicine, Long> {

    Optional<Medicine> findByBarcode(String barcode);

    boolean existsByBarcode(String barcode);

    boolean existsByBarcodeAndIdNot(String barcode, Long id);

    long countByActive(boolean active);

    /**
     * The real search. It never receives null values (the "filterX" flags switch each filter on),
     * which avoids type problems with null parameters in PostgreSQL. Pass an UNSORTED Pageable:
     * the order (by name) is fixed in the query.
     */
    @Query(value = """
            select m,
                   (select coalesce(sum(b.quantityRemaining), 0L) from Batch b
                    where b.medicineId = m.id and b.expiryDate >= :today)
            from Medicine m
            where (:filterForm = false or m.dosageForm = :form)
              and (:filterActive = false or m.active = :active)
              and (lower(m.name) like :pattern
                   or lower(coalesce(m.genericName, '')) like :pattern
                   or lower(coalesce(m.manufacturer, '')) like :pattern
                   or lower(coalesce(m.barcode, '')) like :pattern)
            order by lower(m.name), m.id
            """,
            countQuery = """
            select count(m) from Medicine m
            where (:filterForm = false or m.dosageForm = :form)
              and (:filterActive = false or m.active = :active)
              and (lower(m.name) like :pattern
                   or lower(coalesce(m.genericName, '')) like :pattern
                   or lower(coalesce(m.manufacturer, '')) like :pattern
                   or lower(coalesce(m.barcode, '')) like :pattern)
            """)
    Page<Object[]> searchInternal(@Param("pattern") String pattern,
                                  @Param("filterForm") boolean filterForm,
                                  @Param("form") DosageForm form,
                                  @Param("filterActive") boolean filterActive,
                                  @Param("active") boolean active,
                                  @Param("today") LocalDate today,
                                  Pageable pageable);

    /** Search by name, generic name, manufacturer or barcode text, with optional filters. */
    default Page<Object[]> search(String text, DosageForm form, Boolean active, LocalDate today, Pageable pageable) {
        String pattern = (text == null || text.isBlank())
                ? "%"
                : "%" + text.trim().toLowerCase(Locale.ROOT) + "%";
        return searchInternal(pattern,
                form != null, form != null ? form : DosageForm.OTHER,
                active != null, active != null && active,
                today, pageable);
    }

    /** Active medicines whose available stock is at or below their reorder level (out of stock included). */
    @Query(value = """
            select m,
                   (select coalesce(sum(b.quantityRemaining), 0L) from Batch b
                    where b.medicineId = m.id and b.expiryDate >= :today)
            from Medicine m
            where m.active = true
              and (select coalesce(sum(b.quantityRemaining), 0L) from Batch b
                   where b.medicineId = m.id and b.expiryDate >= :today) <= m.reorderLevel
            order by lower(m.name), m.id
            """,
            countQuery = """
            select count(m) from Medicine m
            where m.active = true
              and (select coalesce(sum(b.quantityRemaining), 0L) from Batch b
                   where b.medicineId = m.id and b.expiryDate >= :today) <= m.reorderLevel
            """)
    Page<Object[]> findLowStock(@Param("today") LocalDate today, Pageable pageable);

    @Query("""
            select count(m) from Medicine m
            where m.active = true
              and (select coalesce(sum(b.quantityRemaining), 0L) from Batch b
                   where b.medicineId = m.id and b.expiryDate >= :today) <= m.reorderLevel
            """)
    long countLowStock(@Param("today") LocalDate today);

    @Query("""
            select count(m) from Medicine m
            where m.active = true
              and (select coalesce(sum(b.quantityRemaining), 0L) from Batch b
                   where b.medicineId = m.id and b.expiryDate >= :today) = 0L
            """)
    long countOutOfStock(@Param("today") LocalDate today);
}

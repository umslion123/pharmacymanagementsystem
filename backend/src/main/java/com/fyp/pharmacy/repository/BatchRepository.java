package com.fyp.pharmacy.repository;

import com.fyp.pharmacy.entity.Batch;
import java.time.LocalDate;
import jakarta.persistence.LockModeType;
import java.util.List;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Database access for batches. Alert queries return rows of [Batch, Medicine]. Pass an UNSORTED Pageable. */
public interface BatchRepository extends JpaRepository<Batch, Long> {

    /** All batches of one medicine, earliest expiry first (the order they should be sold in). */
    List<Batch> findByMedicineIdOrderByExpiryDateAscIdAsc(Long medicineId);

    boolean existsByMedicineIdAndBatchNumber(Long medicineId, String batchNumber);

    boolean existsByMedicineIdAndBatchNumberAndIdNot(Long medicineId, String batchNumber, Long id);

    long countByMedicineId(Long medicineId);

    /**
     * The batches a sale may take from, earliest expiry first: not expired, not empty. The rows are
     * LOCKED until the transaction ends (SELECT ... FOR UPDATE), so a second sale of the same
     * medicine waits and then sees the reduced stock instead of selling the same units twice.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
            select b from Batch b
            where b.medicineId = :medicineId and b.quantityRemaining > 0 and b.expiryDate >= :today
            order by b.expiryDate, b.id
            """)
    List<Batch> findSellableForUpdate(@Param("medicineId") Long medicineId, @Param("today") LocalDate today);

    /** Units that can still be sold: not expired. */
    @Query("""
            select coalesce(sum(b.quantityRemaining), 0L) from Batch b
            where b.medicineId = :medicineId and b.expiryDate >= :today
            """)
    long availableStock(@Param("medicineId") Long medicineId, @Param("today") LocalDate today);

    /** Batches that still hold stock and expire between :from and :to (both days included). */
    @Query(value = """
            select b, m from Batch b
            join Medicine m on m.id = b.medicineId
            where b.quantityRemaining > 0
              and b.expiryDate >= :from and b.expiryDate <= :to
            order by b.expiryDate, b.id
            """,
            countQuery = """
            select count(b) from Batch b
            where b.quantityRemaining > 0
              and b.expiryDate >= :from and b.expiryDate <= :to
            """)
    Page<Object[]> findExpiringBetween(@Param("from") LocalDate from, @Param("to") LocalDate to, Pageable pageable);

    /** Batches that still hold stock but are past their expiry date. */
    @Query(value = """
            select b, m from Batch b
            join Medicine m on m.id = b.medicineId
            where b.quantityRemaining > 0 and b.expiryDate < :today
            order by b.expiryDate, b.id
            """,
            countQuery = """
            select count(b) from Batch b
            where b.quantityRemaining > 0 and b.expiryDate < :today
            """)
    Page<Object[]> findExpired(@Param("today") LocalDate today, Pageable pageable);

    long countByQuantityRemainingGreaterThanAndExpiryDateBetween(int quantity, LocalDate from, LocalDate to);

    long countByQuantityRemainingGreaterThanAndExpiryDateBefore(int quantity, LocalDate before);
}

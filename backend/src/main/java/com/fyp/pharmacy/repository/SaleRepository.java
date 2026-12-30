package com.fyp.pharmacy.repository;

import com.fyp.pharmacy.entity.Sale;
import java.math.BigDecimal;
import java.time.Instant;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Database access for bills. List rows are [Sale, pharmacist full name, total units sold]. */
public interface SaleRepository extends JpaRepository<Sale, Long> {

    /** Next running number for an invoice number. Gaps are normal (a rolled-back sale uses one up). */
    @Query(value = "select nextval('invoice_number_seq')", nativeQuery = true)
    long nextInvoiceSequence();

    /**
     * Bills sold from :from (included) up to :to (not included), newest first. Search text matches
     * the invoice number or the customer name. Never receives nulls. Pass an UNSORTED Pageable.
     */
    @Query(value = """
            select s, u.fullName,
                   (select coalesce(sum(i.quantity), 0L) from SaleItem i where i.saleId = s.id)
            from Sale s
            join User u on u.id = s.pharmacistId
            where s.soldAt >= :from and s.soldAt < :to
              and (lower(s.invoiceNumber) like :pattern
                   or lower(coalesce(s.customerName, '')) like :pattern)
            order by s.soldAt desc, s.id desc
            """,
            countQuery = """
            select count(s) from Sale s
            where s.soldAt >= :from and s.soldAt < :to
              and (lower(s.invoiceNumber) like :pattern
                   or lower(coalesce(s.customerName, '')) like :pattern)
            """)
    Page<Object[]> search(@Param("pattern") String pattern,
                          @Param("from") Instant from,
                          @Param("to") Instant to,
                          Pageable pageable);

    @Query("select count(s) from Sale s where s.soldAt >= :from and s.soldAt < :to")
    long countBetween(@Param("from") Instant from, @Param("to") Instant to);

    /** Total money of the bills in the period. Returns null when there are no bills. */
    @Query("select sum(s.totalAmount) from Sale s where s.soldAt >= :from and s.soldAt < :to")
    BigDecimal sumTotalBetween(@Param("from") Instant from, @Param("to") Instant to);
}

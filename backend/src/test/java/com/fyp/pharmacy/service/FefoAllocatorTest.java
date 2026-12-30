package com.fyp.pharmacy.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fyp.pharmacy.entity.Batch;
import java.util.List;
import org.junit.jupiter.api.Test;

class FefoAllocatorTest {

    private static Batch batch(String number, int remaining) {
        Batch b = new Batch();
        b.setBatchNumber(number);
        b.setQuantityRemaining(remaining);
        return b;
    }

    @Test
    void sumsTheStockOfAllBatches() {
        assertThat(FefoAllocator.available(List.of(batch("A", 5), batch("B", 7), batch("C", 0)))).isEqualTo(12);
    }

    @Test
    void takesEverythingFromTheFirstBatchBeforeTheNext() {
        Batch a = batch("A", 5);
        Batch b = batch("B", 10);

        List<FefoAllocator.Allocation> taken = FefoAllocator.allocate(List.of(a, b), 8);

        assertThat(taken).hasSize(2);
        assertThat(taken.get(0).batch()).isSameAs(a);
        assertThat(taken.get(0).quantity()).isEqualTo(5);
        assertThat(taken.get(1).batch()).isSameAs(b);
        assertThat(taken.get(1).quantity()).isEqualTo(3);
        assertThat(a.getQuantityRemaining()).isZero();
        assertThat(b.getQuantityRemaining()).isEqualTo(7);
    }

    @Test
    void staysInTheFirstBatchWhenItHasEnough() {
        Batch a = batch("A", 5);
        Batch b = batch("B", 10);

        List<FefoAllocator.Allocation> taken = FefoAllocator.allocate(List.of(a, b), 3);

        assertThat(taken).hasSize(1);
        assertThat(a.getQuantityRemaining()).isEqualTo(2);
        assertThat(b.getQuantityRemaining()).isEqualTo(10);
    }

    @Test
    void skipsEmptyBatches() {
        Batch empty = batch("A", 0);
        Batch b = batch("B", 4);

        List<FefoAllocator.Allocation> taken = FefoAllocator.allocate(List.of(empty, b), 4);

        assertThat(taken).hasSize(1);
        assertThat(taken.get(0).batch()).isSameAs(b);
        assertThat(b.getQuantityRemaining()).isZero();
    }

    @Test
    void canTakeExactlyAllTheStock() {
        Batch a = batch("A", 2);
        Batch b = batch("B", 3);

        FefoAllocator.allocate(List.of(a, b), 5);

        assertThat(FefoAllocator.available(List.of(a, b))).isZero();
    }

    @Test
    void refusesMoreThanTheStockAndChangesNothing() {
        Batch a = batch("A", 2);
        Batch b = batch("B", 3);

        assertThatThrownBy(() -> FefoAllocator.allocate(List.of(a, b), 6))
                .isInstanceOf(IllegalArgumentException.class);

        assertThat(a.getQuantityRemaining()).isEqualTo(2);
        assertThat(b.getQuantityRemaining()).isEqualTo(3);
    }

    @Test
    void refusesZeroOrNegativeQuantities() {
        List<Batch> batches = List.of(batch("A", 5));
        assertThatThrownBy(() -> FefoAllocator.allocate(batches, 0)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> FefoAllocator.allocate(batches, -1)).isInstanceOf(IllegalArgumentException.class);
    }
}

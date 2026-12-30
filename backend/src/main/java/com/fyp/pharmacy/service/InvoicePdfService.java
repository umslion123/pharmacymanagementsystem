package com.fyp.pharmacy.service;

import com.fyp.pharmacy.config.PharmacyProperties;
import com.fyp.pharmacy.config.StockProperties;
import com.fyp.pharmacy.dto.response.SaleItemResponse;
import com.fyp.pharmacy.dto.response.SaleResponse;
import com.fyp.pharmacy.service.SimplePdf.Font;
import java.math.BigDecimal;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import org.springframework.stereotype.Service;

/** Draws a bill as a PDF invoice (A4). Long bills continue on extra pages. */
@Service
public class InvoicePdfService {

    /** The finished file and the name it should be saved under. */
    public record InvoicePdf(String fileName, byte[] bytes) {
    }

    private static final float LEFT = 40f;
    private static final float RIGHT = 555f;
    private static final float ROW_HEIGHT = 16f;
    private static final float TABLE_BOTTOM = 110f;  // rows stop above this line
    private static final float TOTALS_MIN_Y = 130f;  // the totals block needs about 51 points below this line
    private static final float FIRST_TABLE_TOP_MARGIN = 20f;

    // Table columns: left edges for text columns, right edges for number columns.
    private static final float COL_NO = LEFT;
    private static final float COL_MEDICINE = 62f;
    private static final float COL_BATCH = 262f;
    private static final float COL_EXPIRY = 336f;
    private static final float COL_QTY_RIGHT = 428f;
    private static final float COL_PRICE_RIGHT = 492f;
    private static final float COL_TOTAL_RIGHT = RIGHT;

    private static final DateTimeFormatter DATE_TIME = DateTimeFormatter.ofPattern("dd MMM yyyy, HH:mm", Locale.ENGLISH);
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("dd MMM yyyy", Locale.ENGLISH);

    private final SaleService saleService;
    private final PharmacyProperties pharmacy;
    private final StockProperties stockProperties;

    public InvoicePdfService(SaleService saleService, PharmacyProperties pharmacy, StockProperties stockProperties) {
        this.saleService = saleService;
        this.pharmacy = pharmacy;
        this.stockProperties = stockProperties;
    }

    /** The invoice of one saved bill. Throws ResourceNotFoundException if there is no such bill. */
    public InvoicePdf forSale(long saleId) {
        SaleResponse sale = saleService.get(saleId);
        return new InvoicePdf(sale.invoiceNumber() + ".pdf", render(sale, pharmacy, stockProperties.zoneId()));
    }

    static byte[] render(SaleResponse sale, PharmacyProperties pharmacy, ZoneId zone) {
        SimplePdf pdf = new SimplePdf();
        pdf.newPage();
        float y = drawHeader(pdf, sale, pharmacy, zone);
        y = drawTableHeader(pdf, y - FIRST_TABLE_TOP_MARGIN);

        List<SaleItemResponse> items = sale.items();
        for (int i = 0; i < items.size(); i++) {
            if (y < TABLE_BOTTOM) {
                pdf.newPage();
                y = drawContinuationHeader(pdf, sale);
            }
            drawRow(pdf, y, i + 1, items.get(i));
            y -= ROW_HEIGHT;
        }

        if (y < TOTALS_MIN_Y) {
            pdf.newPage();
            y = drawContinuationHeader(pdf, sale) + ROW_HEIGHT;
        }
        drawTotals(pdf, y, sale);

        int total = pdf.pageCount();
        for (int i = 0; i < total; i++) {
            pdf.selectPage(i);
            pdf.line(LEFT, 62f, RIGHT, 62f, 0.5f);
            pdf.text(LEFT, 46f, Font.REGULAR, 9f, "Thank you for your purchase.");
            pdf.textRight(RIGHT, 46f, Font.REGULAR, 9f, "Page " + (i + 1) + " of " + total);
        }
        return pdf.toBytes("Invoice " + sale.invoiceNumber());
    }

    /** Pharmacy name, invoice details. Returns the y position below the block. */
    private static float drawHeader(SimplePdf pdf, SaleResponse sale, PharmacyProperties pharmacy, ZoneId zone) {
        float y = 800f;
        pdf.text(LEFT, y, Font.BOLD, 18f, SimplePdf.fit(Font.BOLD, 18f, pharmacy.name(), 330f));
        pdf.textRight(RIGHT, y, Font.BOLD, 22f, "INVOICE");
        y -= 16f;
        if (!pharmacy.address().isBlank()) {
            pdf.text(LEFT, y, Font.REGULAR, 9f, SimplePdf.fit(Font.REGULAR, 9f, pharmacy.address(), 330f));
            y -= 12f;
        }
        if (!pharmacy.phone().isBlank()) {
            pdf.text(LEFT, y, Font.REGULAR, 9f, "Phone: " + SimplePdf.fit(Font.REGULAR, 9f, pharmacy.phone(), 300f));
            y -= 12f;
        }
        y -= 6f;
        pdf.line(LEFT, y, RIGHT, y, 1f);
        y -= 20f;

        String paymentLabel = sale.paymentMethod() == null ? "" : capitalize(sale.paymentMethod().name());
        String customer = sale.customerName() == null ? "Walk-in customer" : sale.customerName();
        String when = DATE_TIME.format(sale.soldAt().atZone(zone));

        pdf.text(LEFT, y, Font.BOLD, 10f, "Invoice no:");
        pdf.text(LEFT + 70f, y, Font.REGULAR, 10f, sale.invoiceNumber());
        pdf.text(310f, y, Font.BOLD, 10f, "Date:");
        pdf.text(310f + 62f, y, Font.REGULAR, 10f, when);
        y -= 15f;
        pdf.text(LEFT, y, Font.BOLD, 10f, "Customer:");
        pdf.text(LEFT + 70f, y, Font.REGULAR, 10f, SimplePdf.fit(Font.REGULAR, 10f, customer, 190f));
        pdf.text(310f, y, Font.BOLD, 10f, "Payment:");
        pdf.text(310f + 62f, y, Font.REGULAR, 10f, paymentLabel);
        y -= 15f;
        String pharmacist = sale.pharmacistName() == null ? "" : sale.pharmacistName();
        pdf.text(LEFT, y, Font.BOLD, 10f, "Served by:");
        pdf.text(LEFT + 70f, y, Font.REGULAR, 10f, SimplePdf.fit(Font.REGULAR, 10f, pharmacist, 190f));
        return y - 4f;
    }

    /** Small header for pages 2 and up. Returns the y position of the first table row. */
    private static float drawContinuationHeader(SimplePdf pdf, SaleResponse sale) {
        float y = 800f;
        pdf.text(LEFT, y, Font.BOLD, 12f, "Invoice " + sale.invoiceNumber() + " (continued)");
        pdf.line(LEFT, y - 8f, RIGHT, y - 8f, 0.5f);
        return drawTableHeader(pdf, y - 30f);
    }

    /** Draws the grey column-title bar with its top at about y. Returns the y of the first row. */
    private static float drawTableHeader(SimplePdf pdf, float y) {
        pdf.fillRect(LEFT, y - 5f, RIGHT - LEFT, 18f, 0.92f);
        pdf.text(COL_NO + 2f, y, Font.BOLD, 9f, "#");
        pdf.text(COL_MEDICINE, y, Font.BOLD, 9f, "Medicine");
        pdf.text(COL_BATCH, y, Font.BOLD, 9f, "Batch");
        pdf.text(COL_EXPIRY, y, Font.BOLD, 9f, "Expiry");
        pdf.textRight(COL_QTY_RIGHT, y, Font.BOLD, 9f, "Qty");
        pdf.textRight(COL_PRICE_RIGHT, y, Font.BOLD, 9f, "Price (Rs)");
        pdf.textRight(COL_TOTAL_RIGHT - 2f, y, Font.BOLD, 9f, "Total (Rs)");
        return y - 20f;
    }

    private static void drawRow(SimplePdf pdf, float y, int number, SaleItemResponse item) {
        pdf.text(COL_NO + 2f, y, Font.REGULAR, 9f, String.valueOf(number));
        pdf.text(COL_MEDICINE, y, Font.REGULAR, 9f,
                SimplePdf.fit(Font.REGULAR, 9f, item.medicineName(), COL_BATCH - COL_MEDICINE - 6f));
        pdf.text(COL_BATCH, y, Font.REGULAR, 9f,
                SimplePdf.fit(Font.REGULAR, 9f, item.batchNumber() == null ? "-" : item.batchNumber(), COL_EXPIRY - COL_BATCH - 6f));
        pdf.text(COL_EXPIRY, y, Font.REGULAR, 9f, item.batchExpiryDate() == null ? "-" : DATE.format(item.batchExpiryDate()));
        pdf.textRight(COL_QTY_RIGHT, y, Font.REGULAR, 9f, String.valueOf(item.quantity()));
        pdf.textRight(COL_PRICE_RIGHT, y, Font.REGULAR, 9f, money(item.unitPrice()));
        pdf.textRight(COL_TOTAL_RIGHT - 2f, y, Font.REGULAR, 9f, money(item.lineTotal()));
        pdf.line(LEFT, y - 5f, RIGHT, y - 5f, 0.25f);
    }

    private static void drawTotals(SimplePdf pdf, float y, SaleResponse sale) {
        y -= 12f;
        float labelX = 380f;
        pdf.text(labelX, y, Font.REGULAR, 10f, "Subtotal");
        pdf.textRight(RIGHT - 2f, y, Font.REGULAR, 10f, money(sale.subtotal()));
        y -= 15f;
        pdf.text(labelX, y, Font.REGULAR, 10f, "Discount");
        pdf.textRight(RIGHT - 2f, y, Font.REGULAR, 10f, "- " + money(sale.discountAmount()));
        y -= 8f;
        pdf.line(labelX, y, RIGHT, y, 0.75f);
        y -= 16f;
        pdf.text(labelX, y, Font.BOLD, 12f, "TOTAL (Rs)");
        pdf.textRight(RIGHT - 2f, y, Font.BOLD, 12f, money(sale.totalAmount()));
    }

    private static String money(BigDecimal amount) {
        return String.format(Locale.ROOT, "%,.2f", amount);
    }

    private static String capitalize(String upper) {
        return upper.charAt(0) + upper.substring(1).toLowerCase(Locale.ROOT);
    }
}

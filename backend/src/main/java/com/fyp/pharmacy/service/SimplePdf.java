package com.fyp.pharmacy.service;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * A very small PDF writer: A4 pages, text in Helvetica (regular and bold), straight lines and
 * grey rectangles. It exists so the invoice needs no extra library. Coordinates are in points
 * (1 point = 1/72 inch) with (0, 0) at the BOTTOM-LEFT corner of the page.
 *
 * Only plain Latin text is supported (letters, digits, punctuation and Western European accents).
 * Any other character, for example Urdu or Arabic letters, is printed as "?".
 */
final class SimplePdf {

    enum Font { REGULAR, BOLD }

    static final float PAGE_WIDTH = 595f;
    static final float PAGE_HEIGHT = 842f;

    // Character widths (1000 = the font size) of Helvetica for the characters 32 to 126.
    private static final int[] REGULAR_WIDTHS = {
            278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
            556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
            611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
            667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
            222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584
    };
    private static final int[] BOLD_WIDTHS = {
            278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
            556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667,
            611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
            667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556,
            278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584
    };

    private final List<StringBuilder> pages = new ArrayList<>();
    private StringBuilder current;

    /** Starts a new page and makes it the one being drawn on. */
    void newPage() {
        current = new StringBuilder();
        pages.add(current);
    }

    int pageCount() {
        return pages.size();
    }

    /** Switches back to an earlier page (0 = first), for example to add "Page 1 of 3" at the end. */
    void selectPage(int index) {
        current = pages.get(index);
    }

    /** Draws text with its left edge at x, on the baseline y. */
    void text(float x, float y, Font font, float size, String text) {
        current.append("BT /").append(fontName(font)).append(' ').append(num(size)).append(" Tf ")
                .append(num(x)).append(' ').append(num(y)).append(" Td (")
                .append(escape(text)).append(") Tj ET\n");
    }

    /** Draws text with its RIGHT edge at xRight. */
    void textRight(float xRight, float y, Font font, float size, String text) {
        text(xRight - width(font, size, text), y, font, size, text);
    }

    void line(float x1, float y1, float x2, float y2, float thickness) {
        current.append(num(thickness)).append(" w ")
                .append(num(x1)).append(' ').append(num(y1)).append(" m ")
                .append(num(x2)).append(' ').append(num(y2)).append(" l S\n");
    }

    /** A filled rectangle. gray: 0 = black, 1 = white. (x, y) is the bottom-left corner. */
    void fillRect(float x, float y, float w, float h, float gray) {
        current.append(num(gray)).append(" g ")
                .append(num(x)).append(' ').append(num(y)).append(' ').append(num(w)).append(' ').append(num(h))
                .append(" re f 0 g\n");
    }

    /** How wide the text is when printed, in points. */
    static float width(Font font, float size, String text) {
        int[] table = font == Font.BOLD ? BOLD_WIDTHS : REGULAR_WIDTHS;
        long total = 0;
        for (char c : clean(text).toCharArray()) {
            total += (c >= 32 && c <= 126) ? table[c - 32] : 556;
        }
        return total * size / 1000f;
    }

    /** Cuts the text and adds "..." so that it is not wider than maxWidth. */
    static String fit(Font font, float size, String text, float maxWidth) {
        String cleaned = clean(text);
        if (width(font, size, cleaned) <= maxWidth) {
            return cleaned;
        }
        String cut = cleaned;
        while (!cut.isEmpty() && width(font, size, cut + "...") > maxWidth) {
            cut = cut.substring(0, cut.length() - 1);
        }
        return cut + "...";
    }

    /** Builds the finished PDF file. */
    byte[] toBytes(String title) {
        if (pages.isEmpty()) {
            newPage();
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        List<Integer> offsets = new ArrayList<>(); // offsets.get(0) is object number 1

        write(out, "%PDF-1.4\n%");
        out.write(0xE2);
        out.write(0xE3);
        out.write(0xCF);
        out.write(0xD3);
        write(out, "\n");

        int pageCount = pages.size();
        StringBuilder kids = new StringBuilder();
        for (int i = 0; i < pageCount; i++) {
            kids.append(5 + 2 * i).append(" 0 R ");
        }
        int infoObject = 5 + 2 * pageCount;

        object(out, offsets, 1, "<< /Type /Catalog /Pages 2 0 R >>");
        object(out, offsets, 2, "<< /Type /Pages /Kids [" + kids.toString().trim() + "] /Count " + pageCount + " >>");
        object(out, offsets, 3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
        object(out, offsets, 4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
        for (int i = 0; i < pageCount; i++) {
            int pageObject = 5 + 2 * i;
            int contentObject = pageObject + 1;
            object(out, offsets, pageObject, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + num(PAGE_WIDTH) + " "
                    + num(PAGE_HEIGHT) + "] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents "
                    + contentObject + " 0 R >>");
            byte[] content = pages.get(i).toString().getBytes(StandardCharsets.ISO_8859_1);
            offsets.add(out.size());
            write(out, contentObject + " 0 obj\n<< /Length " + content.length + " >>\nstream\n");
            out.writeBytes(content);
            write(out, "\nendstream\nendobj\n");
        }
        object(out, offsets, infoObject, "<< /Title (" + escape(title) + ") /Producer (Pharmacy Management System) >>");

        int objectCount = infoObject; // objects are numbered 1..infoObject
        int xrefOffset = out.size();
        write(out, "xref\n0 " + (objectCount + 1) + "\n");
        write(out, "0000000000 65535 f \n");
        for (int offset : offsets) {
            write(out, String.format(Locale.ROOT, "%010d 00000 n \n", offset));
        }
        write(out, "trailer\n<< /Size " + (objectCount + 1) + " /Root 1 0 R /Info " + infoObject + " 0 R >>\n");
        write(out, "startxref\n" + xrefOffset + "\n%%EOF\n");
        return out.toByteArray();
    }

    private static void object(ByteArrayOutputStream out, List<Integer> offsets, int number, String body) {
        offsets.add(out.size());
        write(out, number + " 0 obj\n" + body + "\nendobj\n");
    }

    private static void write(ByteArrayOutputStream out, String text) {
        out.writeBytes(text.getBytes(StandardCharsets.ISO_8859_1));
    }

    private static String fontName(Font font) {
        return font == Font.BOLD ? "F2" : "F1";
    }

    /** A number as PDF wants it: no exponent, "." as decimal point. */
    private static String num(float value) {
        return String.format(Locale.ROOT, "%.2f", value);
    }

    /** Keeps what the PDF font can print (basic Latin and Latin-1 letters). Everything else becomes "?". */
    private static String clean(String text) {
        if (text == null) {
            return "";
        }
        StringBuilder cleaned = new StringBuilder(text.length());
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c == '\t' || c == '\n' || c == '\r') {
                cleaned.append(' ');
            } else if ((c >= 32 && c <= 126) || (c >= 160 && c <= 255)) {
                cleaned.append(c);
            } else if (Character.isLowSurrogate(c)) {
                continue; // the second half of an emoji or other 2-char symbol: one "?" is enough
            } else {
                cleaned.append('?');
            }
        }
        return cleaned.toString();
    }

    /** Makes text safe inside a PDF string: ( ) and \ need a backslash in front. */
    private static String escape(String text) {
        String cleaned = clean(text);
        StringBuilder escaped = new StringBuilder(cleaned.length() + 8);
        for (char c : cleaned.toCharArray()) {
            if (c == '(' || c == ')' || c == '\\') {
                escaped.append('\\');
            }
            escaped.append(c);
        }
        return escaped.toString();
    }
}

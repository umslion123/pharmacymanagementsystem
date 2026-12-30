# Pharmacy Management System (FYP)

Spring Boot REST API + plain HTML/CSS/JavaScript frontend + PostgreSQL (Aiven).

## Project layout

```
backend/    Spring Boot application (Java 26, Maven)
frontend/   Static HTML/CSS/JavaScript pages (no build step)
docs/       Diagrams and report material (added later)
```

## Run the backend

1. Install JDK 26 and set `JAVA_HOME`. Install Maven, or use the Maven bundled with IntelliJ IDEA.
2. In `backend/`, copy `.env.example` to `.env` and fill in the values (table below).
3. Start the app from `backend/`:
   - Terminal: `mvn spring-boot:run`
   - IntelliJ: open the `backend` folder as a Maven project and run `PharmacyApplication`.
4. The first start applies the migrations in `src/main/resources/db/migration/` and creates the first admin.
   The log shows `Migrating schema "public" to version ...` up to version 4, then
   `Created the first admin account 'admin'`.

### Settings in `backend/.env`

| Name | Meaning |
|---|---|
| `DB_URL` | JDBC form of your Aiven URI: `jdbc:postgresql://HOST:PORT/defaultdb?sslmode=require` |
| `DB_USERNAME`, `DB_PASSWORD` | Aiven database user and password |
| `JWT_SECRET` | Long random text that signs login tokens, at least 32 characters. In Git Bash: `openssl rand -base64 48` |
| `BOOTSTRAP_ADMIN_PASSWORD` | Password of the first admin (8 to 72 characters) |
| `BOOTSTRAP_ADMIN_USERNAME`, `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_FULL_NAME` | Optional. Defaults: `admin`, `admin@pharmacy.local`, `System Administrator` |
| `CORS_ALLOWED_ORIGINS` | Optional. Frontend addresses, default `http://localhost:5500,http://127.0.0.1:5500` |
| `PHARMACY_NAME`, `PHARMACY_ADDRESS`, `PHARMACY_PHONE` | Optional. Printed at the top of every PDF invoice |
| `APP_TIMEZONE` | Optional. Decides what "today" is for expiry dates and invoice numbers. Default `Asia/Karachi` |

### First admin

On every start the app checks for an admin. If none exists and `BOOTSTRAP_ADMIN_PASSWORD` is set, it creates one.
After the first successful start, delete the `BOOTSTRAP_ADMIN_PASSWORD` line from `.env`. Change the password
from the Admin pages once they exist.

## Run the frontend

The pages use JavaScript modules, which browsers refuse to load from a `file://` address, so they must be
served by a small web server. With VS Code and the Live Server extension:

1. Start the backend first (it listens on `http://localhost:8080`).
2. In VS Code open the `frontend` folder (opening the whole project folder also works).
3. Right-click `index.html` (the start screen) and choose **Open with Live Server**. It uses port 5500, which the backend allows by default.
4. Choose **Admin Login** or **Pharmacist Login**. Log in as the admin from the "First admin" section below. Pharmacists are created by the admin on the **Users** page.

Restart the backend after updating: the two role-specific login endpoints are new.

If your frontend runs on another address or port, add it to `CORS_ALLOWED_ORIGINS` in `backend/.env`
and restart the backend. If the backend runs somewhere else, change `API_BASE` in `frontend/js/config.js`.

```
frontend/
  index.html                    start screen: exactly two options, Pharmacist Login and Admin Login
  pharmacist-login.html         login page for pharmacists only
  admin-login.html              login page for admins only
  login.html                    old address, just redirects to index.html
  goodbye.html                  shown after the Exit tile (session cleared, tab closed if the browser allows)
  admin/                        Admin pages: dashboard, users, activity, account
  pharmacist/                   Pharmacist pages: dashboard (8 tiles), scan-sell, scan-add, medicines, update-medicine,
                                stock-alerts, bills, profile
  css/styles.css                the only stylesheet
  js/config.js                  backend address and page size
  js/api.js                     every call to the backend (adds the token, handles errors, PDF download)
  js/live.js                    live stock stream: reconnects by itself, shows the "Live" badge
  js/session.js                 who is logged in (token kept in the browser), which login page belongs to which role
  js/nav.js                     Back button logic and keeping filters and page numbers in the address
  js/layout.js                  top bar and menu used by every logged-in page
  js/ui.js                      toasts, dialogs, forms, tables, paging, formatting
  js/paged.js                   a list with Previous/Next that ignores stale answers
  js/medicine.js                medicine and batch forms, badges and details, shared by every medicine page
  js/scanner.js                 the camera loop: pacing, focus and exposure help, dark/glare hints, confirmation, duplicate control; photo reading
  js/frame-decoder.js           reads one camera picture (1D barcodes, QR, DataMatrix) with ZXing: staged, cheap steps first, skips pictures that did not change
  js/ocr.js                     reading the text (and the size of each line) from a camera picture or photo with Tesseract.js, loaded only when used
  js/medicine-match.js          ranks saved medicines against pack text read by OCR (used by Scan to Sell)
  js/pack-reader.js             reads the printed pack from the live camera, picture after picture, until the details are confirmed
  js/pack-image.js              contrast stretching of a pack picture before the text reader (pure functions)
  js/pack-vote.js               votes between pictures, checks picture quality (dark, blurry), gives the "move the pack" advice
  js/code-text.js               understands what a scanned code contains (barcode, GS1, QR with medicine details, link, other) and checks every value
  js/pack-text.js               turns scanned codes and pack text into suggestions (pure functions, no browser needed)
  js/suggest.js                 merges pack and scan values and remembers where each came from
  js/review.js                  the review-and-save dialog (tags, verification tick, batches, save in two steps)
  js/image.js                   shrinks and rotates a photo before it is read
  js/bill.js                    bill details dialog and PDF invoice
  js/pages/                     one small script per page (index.js is no longer used and can be deleted)
```

How it behaves:

- The login token is kept in the browser's `localStorage` until it expires (8 hours). Logging out in one tab logs out the others.
- A page for the wrong role sends you to your own dashboard. This is only for convenience: the backend is what actually refuses.
- When the backend answers 401 (token expired, or the account was deactivated), you are sent to your role's login page.
- Each login page only accepts its own role. An admin who tries the Pharmacist login (or the other way round) is refused by the
  backend with a clear message and gets no token. Logging out leads to the start screen.
- Text from the server is never inserted as HTML, so a name like `<img onerror=...>` is shown as plain text.

Pharmacist pages:

- **Dashboard**: exactly eight tiles (Scan to Add Medicine, Scan to Sell Medicine, View Medicine, View Bill,
  Update Medicine, Profile, Logout, Exit). Both scan tiles work.
  The coloured strip above the tiles (low stock, out of stock, near expiry, expired, today's bills) links to the
  matching Stock alerts tab.
- **Scan to Add Medicine** (`scan-add.html`) receives stock by scanning the barcode on a pack:
  1. Read the barcode with the camera, from a photo, or by typing it. A USB barcode reader works too: it types the
     number and presses Enter. The same number is also tried with leading zeros added or removed (UPC-A and EAN-13).
  2. **Your own records come first.** If the barcode is saved, the card shows its details (generic name, maker, price,
     stock). **No public medicine database is used**, so nothing depends on a barcode being listed somewhere.
  3. **The same camera then reads the pack by itself.** As soon as the barcode is read, the camera stays on, the aiming
     frame disappears and the whole picture is read with Tesseract.js, picture after picture, with no button and no
     photo. A list under the picture fills in live: medicine name (the biggest readable line), generic name ("Each tablet
     contains ..."), manufacturer ("Manufactured by ..."), strength, batch number and expiry date (also the dosage form,
     manufacture date and printed retail price, which are offered only as suggestions). Each value is marked *Seen once*
     or *Confirmed*: several pictures vote, so one misread picture cannot win, and look-alike characters (O/0, I/1) in a
     batch number are matched. Reading stops by itself when the name, batch number and expiry date (for a medicine you
     already have: batch number and expiry date) are each confirmed, or after 30 seconds with whatever was found. Packs
     with a 2D code (GS1 DataMatrix or QR) give the batch and expiry from the code itself (see *QR codes* below).
     If the text is unclear the page says what to do: *too dark*, *blurry, hold still / move back*, *glare, tilt the
     pack*, *no printed text in view*, or *still looking for: batch number*. If nothing could be read it keeps the camera
     on and offers **Read the pack again** or typing the details. If the barcode was typed or read from a photo, one
     press on **Read the pack with the camera** does the same. A photo of the pack (further down the page) still works
     as a last resort.
  4. **Review and save** (`js/review.js`): the form opens **by itself** with everything read. Every field has a tag:
     *Read from pack*, *From 2D code*, *Scanned*, *Default value*, *Enter manually* or *Entered by you*. You check each
     field against the pack and correct it. Anything that could not be read stays empty: selling price, batch number,
     expiry date, quantity and purchase price are **never guessed** (quantity and purchase price are not printed on
     packs at all; the printed retail price is only offered as the selling price). Save stays disabled until you tick
     *I checked these details against the pack*. A new medicine is saved first and then its first batch; if the batch
     fails, the dialog stays open, locks the medicine part and retries only the batch. If you close the form without
     saving, nothing is saved and you can reopen it or read the pack again.
  5. **Later scans of the same barcode** find the saved medicine straight from your database, with no outside request.
     **Several batches** are fine: each delivery is its own batch with its own expiry date and quantity (sales use the
     earliest expiry first). A batch number that already exists for the medicine is refused with a clear message; an
     expiry under 3 months away is flagged; pack text that describes a different medicine or strength is warned about.
  6. **Already typed in by hand without a barcode?** After the pack is read, if a medicine with the same name and no
     barcode exists, the form does not open on its own. The card lists it with **Link barcode to this**, so the medicine
     is not added twice and the next scan finds it. **Add new medicine** is still there if it really is a new one.
  No model is trained and no paid service is used. All values are suggestions; nothing is saved until you press the
  save button in the review dialog. The page also lists the stock you added in this visit. The text reader (Tesseract.js
  and its English data, a few MB) is downloaded the first time it is used, so the first pack read needs the internet;
  after that the browser keeps it. It starts downloading when the camera starts, so it is usually ready by the time the
  barcode is read.
  **QR codes and other 2D codes.** The camera reads 1D barcodes and 2D codes (QR, DataMatrix) at the same time; you do
  not choose a mode. What the code contains is worked out by `js/code-text.js`:
  - *Medicine details* (labelled text such as `Name: ...`, `Batch: ...`, `Exp: 01/2031`, a JSON object, `key=value`
    pairs, a GS1 string like `(01)...(17)...(10)...`, or a GS1 Digital Link web address) are decoded: medicine name,
    generic name, manufacturer, strength, dosage form, batch number, manufacture date, expiry date, printed price and
    the barcode number. Every value is checked first (a batch number must look like one, an expiry date must be a real
    date, a price must be positive and sensible). A value that does not pass is left out and the status line says
    which one ("Left out because they did not look right: expiry date"); nothing is guessed.
  - *Web links* (`https://...`) are never opened and never fetched. The page only says "That QR code is a web link
    (host), not medicine data. It was not opened." (a link in GS1 Digital Link form is read for its numbers only).
    Other things such as Wi-Fi, contact, phone and message codes, and plain words, are ignored with a short message.
    `javascript:`, `data:` and `file:` addresses are never used for anything.
  - *Duplicates:* the same ignored code is announced once, not on every picture, and a code that was already read is
    not read twice.
  - *QR plus the printed text:* a QR code can be scanned first, or while the camera is already reading the pack. The
    values from the code are tagged **From 2D code** and win over the printed text, because a code is exact. The printed
    text (OCR) fills only what the code did not contain. If the printed text says something different (for example another
    batch number), the field keeps the QR value and a hint under it says what the pack text reads, so you check the pack.
    If the code already has everything needed, no pack reading is needed and the form opens at once.
  - *A QR code with no barcode number:* the medicine is looked up by its name (and strength, when both are known). If
    exactly one saved medicine matches, the add-stock form opens for it. Otherwise the new-medicine form opens with
    the barcode field empty and marked *Not found*.
  - Typing or pasting a code into the barcode box (or a USB reader) goes through the same checks.
  Everything stays editable in the review form, and nothing is saved until you tick the verification box.
  **How the camera scanner works (speed and reliability):** it asks the camera for a sharp picture (up to 1080p) with
  continuous focus and exposure where the device supports them, and shows a **Light on** button when the camera has a
  light. Only the area inside the on-screen frame is read, so text or other barcodes around it cannot confuse it.
  *Staged reading* (`js/frame-decoder.js`): every picture first gets the two quick reads (1D barcode, QR/DataMatrix).
  Only if those find nothing, one extra kind of help is tried per picture, cheapest first: sideways barcodes,
  sharpening (a little out of focus), half size (more out of focus or a small code), brightening (dim light) and
  evening out glare or shadow; a picture that is plainly dim or lit unevenly starts with the help made for it.
  *No repeated work:* a picture that has not changed since the last one (a camera held still on an empty table) is
  not read again once every kind of help has been tried on it. After about 14 pictures with nothing found the scanner
  goes into a low-effort mode (extras only every third picture and a longer rest between pictures) and returns to full
  effort the moment something new comes into view. On a view with no barcode this uses about two thirds less
  processor time than before (measured, see below).
  *Fewer wrong reads:* a read is trusted at once only when it is solid: a QR/DataMatrix code (it carries its own error
  correction), or a long EAN-13 / UPC-A / longer Code 128 from a clear, unprocessed picture. Anything that needed
  help (brightening, sharpening, half size), anything read from a washed-out picture (glare, faded print, dim room)
  and short or check-digit-less codes (EAN-8, UPC-E, ITF, Code 39) must be confirmed: the same picture is read a
  second, different way, or the same text must be read again from a new picture. The slower, more aggressive
  "try harder" reading is used only for photos, never live (it made false EAN-8/EAN-13 numbers from printed text).
  *Hints:* if the picture stays too dark the page says so (and offers the light button when the camera has one); if
  glare hides the code it says to tilt the pack. Where the camera allows it the scanner nudges the exposure up for a
  dark scene and refocuses after a few seconds without a read. It works at a relaxed pace (it never keeps a phone's
  processor busy), pauses in a hidden tab and skips a covered lens. A code is reported once. If the browser has its
  own barcode detector (Chrome on Android), that is tried first, and the library is the fallback. A read gives
  a beep (switch it off with the checkbox under the buttons; it is remembered on that device), a short vibration, and
  an immediate status line. Tips for the best result: hold the barcode inside the frame, about 15 cm away, flat to
  the camera, with light on it (use the light button in a dark room), and keep still for a moment so it can focus.
  *Reading the printed pack:* every other camera picture is read with its contrast stretched (dark print on a dim,
  washed-out or small pack reads better), and the pictures in between are read as they come; the two kinds of reading
  vote together. A line that is an address (a city, a country, "Made in") is never taken as the medicine name, and a
  brand with a number in it (Augmentin 625) is accepted as a name.
  *Measured (on computer-made test pictures only, not on a phone with real packs):* 163 barcode pictures in 12 conditions (normal, small, large,
  tilted, sideways, dim, glare, shadow, blurred, low contrast, noisy) played into the real camera code: found 154 of 163
  before, 155 of 163 now (blurred pictures 7 of 14 before, 13 of 14 now). Wrong reads: 0 before and 0 now, also on
  28 pictures with no barcode and 300 sequences of noise. Time to the first read is about the same (median 49 ms
  before, 59 ms now; the very hardest conditions need a second look on purpose, glare up to about 1.3 s). A view with
  no barcode costs about 66% less processor time. Pack text (80 pictures: 8 pack designs in 10 conditions): name,
  batch and expiry correct 185 of 240 before, 207 of 240 now; wrong values 20 before, 12 now.
  Notes: the **camera only works on `https` pages or `localhost`** (Live Server is fine). The two libraries come from
  the jsDelivr CDN at pinned versions (ZXing 0.21.3, Tesseract.js 5.1.1), so the computer needs internet access
  when scanning. The text reader downloads a few MB of language data the first time it is used, and the page says so.
  No backend change was needed: it uses the existing by-barcode, medicine, medicine-search and batch endpoints.
- **Scan to Sell Medicine** (`scan-sell.html`, the point of sale). The camera stays on and every pack held in front of
  it goes into the **cart**: the same pack shown again after a short gap adds one more; a pack left in view is counted
  once. Other ways in: a USB barcode reader or typing the number (Enter adds), a photo of a barcode, a QR code that
  carries the barcode number, or **search by name** for packs without a barcode. Rules:
  - A medicine must already be in your records (add it first with Scan to Add). An unknown barcode, a discontinued
    medicine and an out-of-stock medicine (expired batches do not count) are refused with a message and never enter
    the cart.
  - A line can never go above the stock on the shelf: the next scan is refused ("only 5 in stock"), `+` stops, and a
    typed quantity above the stock marks the line red and blocks **Complete sale**. A quantity below 1 becomes 1.
  - The cart follows the live stock stream: if another counter sells the same medicine, the lines update by themselves
    and a line that is no longer available is marked.
  - Optional customer name, payment (Cash or Card) and a discount amount (zero or more, two decimals at most, never
    more than the subtotal). The preview total is for the screen only.
  - **Complete sale** asks once ("3 items, total Rs 49.50, paid by card ... a bill cannot be changed or cancelled
    afterwards"), then sends **only medicine ids and quantities** plus customer, payment and discount to
    `POST /api/pharmacist/sales`. Prices, batches (first expiry first) and the total come from the backend. The
    button is locked while the request runs, so a double click makes one bill. The saved bill opens at once with
    its PDF invoice button, and the cart and form are reset for the next customer.
  - If the sale is refused (for example "Not enough stock for ...") nothing is saved, the cart stays and shows the true
    stock. If the server cannot be reached at all, the page says the sale **may or may not** have been saved and to
    check **View bills** before trying again (it never sends it a second time by itself).
  - Leaving the page with items in the cart asks for confirmation; the cart is not saved anywhere until the sale
    succeeds. Camera, beep and light work as in Scan to Add (same scanner code).
  - **Same scanning improvements as Scan to Add.** The page uses the same staged barcode/QR decoder (dark, glare, blur
    and tilted packs; wrong reads are checked before they are accepted), the same focus/exposure/torch handling and the
    same "too dark / glare" hints. On top of that:
    - **Unknown barcode -> the pack is read.** If a barcode (or a QR code with a name) is not in your records and the
      camera is on, the page reads the printed pack text (OCR, up to 15 s, stops early once the name is certain) and
      searches **your own records** (the same `GET /api/pharmacist/medicines?search=` that reads PostgreSQL) by brand
      and generic name. It then lists up to five likely medicines, best first ("Is it one of these?"), ranked by name,
      strength (a different strength is pushed down), generic name and manufacturer (`js/medicine-match.js`).
      **Nothing is added by itself**: you tap **Add** on the right one, or **None of these**. A pack with no barcode
      in view can be read with the **Identify by pack text** button, and after 10 s without a read the page suggests it.
    - **No duplicates.** A code in flight or seen less than 1.2 s ago is dropped before it reaches the cart; a pack held
      in view counts once; the same pack shown again after a gap adds one more.
    - **Faster feedback.** The beep and a green flash on the aiming frame come the moment the code is read, before the
      lookup finishes. Lookups are remembered for 20 s, so the same pack scanned again does not call the server again;
      the memory is dropped when stock changes (live stream) and after every sale.
    - Sales, cart limits, discount rules, stock deduction (first expiry first) and the checkout flow are unchanged.
- **View medicine** is read-only: search by name, generic name, manufacturer or barcode, filter by dosage form
  and status, and open a medicine to see every batch with its expiry countdown.
- **Update medicine** adds, edits, discontinues and deletes medicines, receives stock and corrects batches.
  A medicine that ever had stock cannot be deleted, only discontinued.
- **Stock alerts**: low stock, near expiry (you can choose 30, 60, 90 or 180 days) and expired batches.
- **View bills**: search, date range, bill details and the PDF invoice. The PDF is fetched with the login token and
  opened in a new tab. If the browser blocks the new tab, the file is downloaded instead.
- **Live**: the dashboard, medicine lists, alerts and bills reload by themselves when the backend reports a change,
  so two counters see the same stock. The small "Live" badge turns into "Reconnecting…" if the connection drops,
  and the page reloads its data once the connection is back. Nothing needs a manual refresh.
- **Exit** asks for confirmation, logs out and opens `goodbye.html`. A web page cannot always close its own tab,
  so that page tells you to close it yourself when the browser refuses.

## Back buttons and navigation

- Every page (Admin and Pharmacist), every dialog and both login pages have a **Back** button at the top-left.
- On a page it goes to the previous page of the app, or to the dashboard if the page was opened directly. It never goes to a login page.
  On a dashboard it opens the start screen and keeps you logged in (open a dashboard again from there, or press the browser's forward button).
- In a dialog (add or edit form, medicine details, bill details, confirmations) it closes that dialog and returns to the page or dialog underneath.
  Nothing is saved or changed by it.
- Search text, filters, the chosen stock alert tab and the page number are kept in the address bar, so Back and reloads return you to the
  same view. Switching a tab does not add history entries.
- The browser's own back button does not close an open dialog; use the dialog's Back button.

## API so far

| Method and URL | Who | Purpose |
|---|---|---|
| `POST /api/auth/admin/login` | everyone | Same body. Only an Admin account gets a token; a Pharmacist gets 403. Used by `admin-login.html`. |
| `POST /api/auth/pharmacist/login` | everyone | Same body. Only a Pharmacist account gets a token; an Admin gets 403. Used by `pharmacist-login.html`. |
| `POST /api/auth/login` | everyone | Body `{"username": "...", "password": "..."}`. The username can also be the email. Returns a token for any role (kept for Postman and curl). |
| `GET /api/auth/me` | any logged-in user | Returns the current user |
| `PUT /api/auth/me/password` | any logged-in user | Body `{"currentPassword": "...", "newPassword": "..."}`. Changes your own password. |
| `GET /api/admin/dashboard` | Admin | User counts and the 10 latest activity entries |
| `GET /api/admin/activity?page=0&size=20` | Admin | Full activity log, newest first |
| `GET /api/admin/users?search=&role=&active=&page=0&size=20` | Admin | List and search users (all filters optional) |
| `GET /api/admin/users/{id}` | Admin | One user |
| `POST /api/admin/users` | Admin | Create a user: `fullName`, `username`, `email`, `phone` (optional), `password`, `role` |
| `PUT /api/admin/users/{id}` | Admin | Update `fullName`, `email`, `phone`, `role` (the username never changes) |
| `PATCH /api/admin/users/{id}/status` | Admin | Body `{"active": true}` or `{"active": false}` |
| `PUT /api/admin/users/{id}/password` | Admin | Body `{"newPassword": "..."}`: reset someone's password |
| `DELETE /api/admin/users/{id}` | Admin | Soft delete (the row stays, the user disappears) |
| `GET /api/pharmacist/medicines?search=&dosageForm=&active=&page=0&size=20` | Pharmacist | List and search medicines (name, generic name, manufacturer or barcode text). Each row has `availableStock` and `stockStatus` |
| `GET /api/pharmacist/medicines/by-barcode?code=...` | Pharmacist | Find the medicine with a scanned barcode (404 if none) |
| `GET /api/pharmacist/medicines/{id}` | Pharmacist | One medicine plus all its batches (earliest expiry first) |
| `POST /api/pharmacist/medicines` | Pharmacist | Add a medicine. Required: `name`, `dosageForm` (`TABLET`, `CAPSULE`, `SYRUP`, `INJECTION`, `CREAM_OINTMENT`, `DROPS`, `OTHER`), `sellingPrice`, `reorderLevel`. Optional: `genericName`, `manufacturer`, `barcode`, `strength` |
| `PUT /api/pharmacist/medicines/{id}` | Pharmacist | Update a medicine (same fields). `"active": false` discontinues it, `true` brings it back |
| `DELETE /api/pharmacist/medicines/{id}` | Pharmacist | Only if the medicine never had any stock; otherwise discontinue it |
| `GET /api/pharmacist/medicines/{id}/batches` | Pharmacist | Batches of one medicine |
| `POST /api/pharmacist/medicines/{id}/batches` | Pharmacist | Receive stock: `batchNumber`, `manufactureDate` (optional), `expiryDate`, `quantity`, `purchasePrice` (optional) |
| `PUT /api/pharmacist/batches/{id}` | Pharmacist | Correct a batch, including a stock count: `quantityReceived` and `quantityRemaining` |
| `GET /api/pharmacist/stock/summary` | Pharmacist | Dashboard numbers: active medicines, out of stock, low stock, near-expiry batches, expired batches |
| `GET /api/pharmacist/stock/low?page=0&size=20` | Pharmacist | Medicines at or below their reorder level (out of stock included) |
| `GET /api/pharmacist/stock/near-expiry?days=90&page=0&size=20` | Pharmacist | Batches with stock that expire within `days` days (default 90) |
| `GET /api/pharmacist/stock/expired?page=0&size=20` | Pharmacist | Batches past their expiry date that still hold stock |
| `GET /api/pharmacist/stock/stream` | Pharmacist | Live stock updates (Server-Sent Events). See "Live updates" below |
| `POST /api/pharmacist/sales` | Pharmacist | Complete a sale: `{"customerName": "optional", "paymentMethod": "CASH" or "CARD", "discountAmount": 0, "items": [{"medicineId": 1, "quantity": 2}]}`. Returns the saved bill |
| `GET /api/pharmacist/sales?search=&from=&to=&page=0&size=20` | Pharmacist | Bill history, newest first. `search` matches invoice number or customer name; `from` and `to` are days like `2026-12-31` |
| `GET /api/pharmacist/sales/{id}` | Pharmacist | One bill with all its lines |
| `GET /api/pharmacist/sales/today` | Pharmacist | Number of bills and money taken today |
| `GET /api/pharmacist/sales/{id}/invoice` | Pharmacist | The bill as a PDF invoice (A4). Returns `application/pdf` |

Lists return `{content, page, size, totalElements, totalPages}` (`page` starts at 0).
Errors return `{timestamp, status, error, message, fieldErrors}`.
An Admin cannot change their own role, deactivate themselves or delete themselves.

### Sales rules

- The client sends only medicine ids and quantities. Prices come from the database and are copied onto the bill, so an old bill never changes when a price changes later.
- Stock is taken first-expired-first-out: the batch that expires first is used first, expired batches are never used. A medicine taken from two batches appears as two lines on the bill (each line shows its batch number and expiry date).
- A sale is all-or-nothing. If one item lacks stock, nothing is saved and the message says which medicine and how many are available.
- The batches being sold are locked while the sale runs, so two cashiers cannot sell the same last units.
- Discontinued medicines cannot be sold. The same medicine on two lines is added together.
- Invoice numbers look like `INV-20261227-000001` (date in the pharmacy time zone, then a running number). Gaps in the running number are normal.
- Bills cannot be edited, voided or refunded. This was decided in Step 2 (no refund tables).
- Each sale is written to the activity log (`SALE_COMPLETED`). The Admin dashboard now also returns `stock` (the same numbers as `/stock/summary`) and `todaySales`.

### PDF invoices

The invoice is drawn by the backend with a small built-in PDF writer (no extra library). It shows the pharmacy
details from `.env`, the invoice number, date (pharmacy time zone), customer, who served, every line with its
batch and expiry, the subtotal, discount and total, and page numbers when a bill is long.
Only plain Latin text can be printed: letters outside it (for example Urdu in a customer name) appear as `?`.

The URL needs the login header, so the frontend cannot just link to it. Fetch it and open the result:

```js
const res = await fetch(`${API}/api/pharmacist/sales/${id}/invoice`, { headers: { Authorization: `Bearer ${token}` } });
const url = URL.createObjectURL(await res.blob());
window.open(url);            // or set it as the src of an <iframe>, or download it with an <a download>
```

### Live updates (stock stream)

`GET /api/pharmacist/stock/stream` stays open and sends a message when stock changes (a sale, a delivery, a
correction, or a medicine change). The message names what changed, then the page reloads its numbers:

```
event: stock-changed
data: {"reason":"SALE","medicineIds":[3,7]}
```

`reason` is `SALE`, `BATCH_RECEIVED`, `BATCH_UPDATED` or `MEDICINE_CHANGED`. A `connected` event arrives first, and
a keep-alive comment every 25 seconds. The server closes the stream after 30 minutes, so the page must reconnect.
Messages are sent only after the change is safely saved.
The browser's `EventSource` cannot send the login header, so the frontend reads the stream with `fetch()`
(`frontend/js/live.js` is that small module, with reconnecting added):

```js
const res = await fetch(`${API}/api/pharmacist/stock/stream`, { headers: { Authorization: `Bearer ${token}` } });
const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
for (;;) {
  const { value, done } = await reader.read();
  if (done) break;                 // closed by the server: reconnect after a short wait
  console.log(value);              // text of one or more events
}
```

### Stock rules

- A medicine does not store its stock. `availableStock` is the sum of `quantityRemaining` over its batches that are not expired.
- A batch is usable up to and including its expiry date and expired from the next day. "Today" follows `app.stock.timezone` (default `Asia/Karachi`, override with `APP_TIMEZONE`).
- `stockStatus`: `OUT_OF_STOCK` (nothing sellable), `LOW_STOCK` (at or below `reorderLevel`), otherwise `IN_STOCK`.
- Batch status: `EMPTY`, `EXPIRED`, `NEAR_EXPIRY` (within `app.stock.near-expiry-days`, default 90), `OK`.
- Batch numbers are stored in upper case, and a medicine cannot have the same batch number twice.
- Already-expired stock cannot be received. A discontinued medicine cannot receive stock.
- Batches are never deleted: to write off stock, set `quantityRemaining` to what is really left (0 if nothing).
- Every medicine and batch change is written to the activity log, so the Admin dashboard shows it.

Send the token on every call after login: `Authorization: Bearer <accessToken>`.

Quick test with curl (Git Bash):

```
curl -s -X POST http://localhost:8080/api/auth/login -H "Content-Type: application/json" \
     -d '{"username":"admin","password":"YOUR-PASSWORD"}'
curl -s http://localhost:8080/api/admin/dashboard -H "Authorization: Bearer PASTE-TOKEN"
```

Role-specific logins (a wrong password always gives the same 401, so the role is never revealed):

```
curl -s -X POST http://localhost:8080/api/auth/admin/login -H "Content-Type: application/json" \
     -d '{"username":"admin","password":"YOUR-PASSWORD"}'
curl -s -X POST http://localhost:8080/api/auth/pharmacist/login -H "Content-Type: application/json" \
     -d '{"username":"admin","password":"YOUR-PASSWORD"}'
```

Expected results: the first returns a token; the second (an admin on the pharmacist login) gives 403 and no token; wrong password gives 401; no token gives 401; the admin token on `/api/pharmacist/medicines` gives 403.

## Deployment

`DEPLOY.md` explains how to put the project online (backend on Render with Docker, frontend as a static site) and how to
update it later with `git push`. The files involved: `render.yaml`, `backend/Dockerfile`, `backend/.dockerignore` and
`PRODUCTION_API` in `frontend/js/config.js`.

## Backend tests

`backend/src/test` has plain unit tests (no database, no Spring): `FefoAllocatorTest` (first-expiry-first stock rule) and
`PasswordRulesTest`. In IntelliJ IDEA: right-click `backend/src/test/java` and choose **Run 'All Tests'**, or open the
Maven tool window and run **Lifecycle > test**. IntelliJ uses its own bundled Maven, so no separate Maven install is needed.

To add the Maven wrapper (`mvnw`, optional): Maven tool window, press **Ctrl twice** (Run Anything), type
`mvn wrapper:wrapper -Dmaven=3.9.11` and press Enter. Commit the new `mvnw`, `mvnw.cmd` and `.mvn` folder.

## Database rules

- Never edit a migration that has already run. To change the schema, add a new file (`V5__...sql`).
- Hibernate never creates or changes tables (`ddl-auto: validate`). Flyway is the only schema owner.
- Secrets live in `backend/.env` or in environment variables, never in Git.

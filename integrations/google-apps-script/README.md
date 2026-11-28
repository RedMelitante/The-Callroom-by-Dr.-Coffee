# Backend: Google Apps Script

`Code.gs` is the website's backend. It runs in **redmelitante@gmail.com**'s Google account, at the web app URL set as `PUBLIC_FORMS_ENDPOINT` on Cloudflare.

| What | How it works |
| --- | --- |
| **Coffee cart booking** (`book`) | Yellow **PENDING** event on the cart calendar (`CONFIG.calendarId`), plus an email to `CONFIG.notifyEmail` |
| **Booking cancellation** (`cancel`, from My account) | The event turns red ("CANCELLED"), plus an email |
| **Order: pickup or in-hospital delivery** (`order`) | Saved in the **orders Sheet**, plus an email to `CONFIG.notifyEmail`. Customers who gave an email get updates |
| **Order numbers** (`reserve`) | CR-1001, CR-1002, … reserved before the QR payment step |
| **Delivery settings / order status** (`settings`, `status`) | Read by checkout and the confirmation pages |
| **Staff screen** (`staff`) | List today's orders, change status, pause delivery, view receipts. Needs the **staff key** |

## One-time setup (about 10 minutes)

1. **Receipts folder access.** The script saves receipt screenshots to the Drive folder `1FM5SnPUdqiIb_3hFnmqkB_U6XNWKRZAx` (`ORDERS.receiptsFolderId`). If that folder isn't owned by redmelitante@gmail.com, open it in Drive, click **Share**, and add redmelitante@gmail.com as **Editor**. Keep it **Restricted**: don't make it public. Staff see receipts through the staff screen, not through Drive.
2. **Update the script.** In script.google.com (signed in as redmelitante@gmail.com), open the project for the web app URL. Replace everything in `Code.gs` with this file and click **Save**.
3. **Time zone.** **Project Settings** (gear icon) → Time zone **(GMT+08:00) Manila**.
4. **Run `setup`.** Pick **setup** in the function dropdown and click **Run**. Allow the permissions it asks for (Sheets, Drive, Gmail, Calendar). On "Google hasn't verified this app", click **Advanced → Go to … (unsafe)**. Then open **Executions** and read the log:
   - **Sheet:** the link to the new **"The Callroom — Orders & Delivery"** spreadsheet. Bookmark it.
   - **Staff key:** a 20-character code. Staff enter it once on the staff screen. Keep it private.
   - **Receipts folder OK:** if it says it can't open the folder instead, redo step 1 and run `setup` again.

   `setup` is safe to run again. It keeps the existing Sheet, settings and staff key.
5. **Deploy a new version** (keeps the same URL): **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**.
6. **Protect the staff screen with Cloudflare Access** (free for up to 50 users):
   - Cloudflare dashboard → **Zero Trust → Access → Applications → Add an application → Self-hosted**.
   - **Application domain:** `callroomcoffee.com`, path `staff`. Add a second one for path `staff/*`.
   - **Policy:** Action **Allow**, Include → **Emails**: `redmelitante@digitalservicesmaster.com`. Add more staff emails here later.
   - **Login method:** One-time PIN. Staff get a code by email.
   - The staff key is still needed on top of this. The `*.workers.dev` address isn't covered by Access, so turn it off after launch (Worker → Settings → Domains & Routes).
7. **Open** `https://callroomcoffee.com/staff/deliveries` on the staff phone, sign in, enter the staff key, and tap **"Tap to turn on sound alerts"**.

If you deploy the new script before running `setup`, nothing breaks. Orders are still emailed as before, and delivery stays hidden until the Sheet exists.

## The orders Sheet

| Tab | What it's for |
| --- | --- |
| **Orders** | One row per order: status, payment method and status, Ref No., receipt file, customer, delivery details, a time for each status, and minutes from order to delivered. The script writes it; you can read, filter or export it. |
| **Settings** | `delivery_enabled` (the pause switch), `delivery_days`, `delivery_start`, `delivery_end`, `slot_minutes`, `max_per_slot` (6), `asap_minutes` (20), `qr_account_name`. Edit the **value** column; changes apply within 30 seconds. |
| **Departments**, **Floors** | Dropdown lists at checkout, one per row. **These are placeholders**: replace them with the hospital's lists. |
| **Report** | Deliveries per day with average minutes, top departments, busiest hours. Updates automatically. |

## How a QR Ph order works

1. At checkout the customer gets an order number (e.g. CR-1007), saves or scans the shop's QR, pays the **exact amount** (they can copy it), and enters the **Ref No.** They can also upload a receipt screenshot.
2. The order arrives as **Check payment**: an email, and a card on the staff screen with a sound alert.
3. Staff find the payment in the shop's GCash app by **amount and Ref No.**, then tap **Payment received · start**. The customer's confirmation page updates and they get a "confirmed" email.
   - **Always check the real account.** Screenshots can be faked or reused.
   - The staff screen warns if a Ref No. was already used on another order.
   - If the payment can't be found within 10 minutes, tap **Issue** and call the customer.
4. **Delivery:** Preparing → Out for delivery → Delivered. **Pickup:** Preparing → Ready → Picked up. The customer is emailed when the order goes out and when it's delivered (or when it's ready, for pickup).

Cash on delivery (delivery only) skips the payment check. The staff card shows **"Collect ₱X cash"**, and the payment is marked collected when the order is delivered.

## Limits to know

- **Email:** free Gmail sends to about **100 recipients a day**. Each order emails 2 staff addresses, plus up to 3 customer updates. With many orders, move the script to a Google Workspace account (1,500 a day) or a transactional email service.
- **Script run time:** free accounts get about **90 minutes of script time a day**. The staff screen checks every 20 seconds and customer trackers every 30 seconds while open, roughly 0.5 s each. That's fine for normal use. Close the staff screen when the shop is closed.
- **SMS:** `notifyCustomerSms_` is an empty hook for a future SMS provider. It only runs for customers who ticked "Text me…".

## Changing things later

- **Notification emails:** `CONFIG.notifyEmail` (comma-separated). **Cart calendar:** `CONFIG.calendarId`. **Receipts folder:** `ORDERS.receiptsFolderId`.
- **Delivery hours, slot size, pause, lists:** in the Sheet (no code change).
- **The QR code:** replace `public/images/qrph-gcash.png` in the website repo (same name), and update `qr_account_name` in Settings.
- After editing `Code.gs`: **Deploy → Manage deployments → Edit → New version → Deploy**.

## If something goes wrong

- **The website says it couldn't send:** open the script → **Executions** for the error.
- **"Run setup() first" in Executions:** do step 4.
- **`CONFIG_ERROR` on bookings:** the script can't open the calendar in `CONFIG.calendarId`.
- **Times are off by hours:** the project time zone isn't Manila (step 3).
- **Staff screen says the key wasn't accepted:** run `setup` and use the key from the log. It only changes if someone deletes the `STAFF_KEY` script property.

/*******************************************************************
 * Coffee Cart & Events Booking — Backend (Google Apps Script)
 *
 * WHAT THIS DOES
 * - Customers pick an event date, then a 30-minute time slot (default
 *   business hours: 7:00 AM to 8:30 PM), a package tier, guest count,
 *   and event location.
 * - There is only ONE cart/team. Time slots are NOT exclusive — more
 *   than one customer can request the same slot on purpose. Dates are
 *   not blocked either, even a configured "closed" weekday — the
 *   customer just sees a heads-up that the business is normally closed
 *   that day, but can still submit the request. This is all
 *   intentional: the business would rather see every request and have
 *   staff sort out any overlap or off-day request by phone than have
 *   the system silently turn someone away.
 * - Every request is turned into a "PENDING" event (colored yellow) on
 *   the single Google Calendar, covering that slot's 30 minutes.
 *   Overlapping requests simply create overlapping calendar events —
 *   that's how staff see there's a clash to resolve by phone.
 * - The staff member gets an email the moment a request comes in,
 *   calls the customer to confirm real details (final headcount,
 *   exact address, setup time, add-ons, and to resolve any overlapping
 *   request for the same slot), then edits the calendar event directly
 *   (rename, recolor, resize/move) as needed. No auto-expiry — pending
 *   events sit until dealt with.
 *
 * PACKAGES LIVE IN WORDPRESS, NOT HERE
 * - Package names, prices, descriptions, and what's included are
 *   managed in the WordPress plugin's settings page (Settings →
 *   Coffee Cart Booking → Manage Packages), so staff can add, edit,
 *   or remove packages without a developer touching any code.
 * - The widget sends whichever package label the customer picked
 *   along with the booking request (see createBookingRequest below);
 *   this backend just records it on the calendar event and in the
 *   staff email. It never needs to know the package list itself.
 *
 * SETUP
 * 1. Fill in CONFIG below: notification email + the cart's Calendar ID
 *    + business hours (if different from the 7 AM–8:30 PM default).
 * 2. In this Apps Script project: Project Settings (gear icon) > set
 *    the project Time Zone to match the business (e.g. Asia/Manila).
 *    Apps Script's Date object behaves relative to this setting, not
 *    the visitor's browser — skip this and every slot will be off by
 *    however many hours separate the timezones.
 * 3. Deploy > New deployment > type "Web app".
 *      Execute as: Me
 *      Who has access: Anyone
 * 4. Copy the Web App URL it gives you and paste it into the
 *    WordPress plugin's Settings > Coffee Cart Booking page.
 *******************************************************************/

const CONFIG = {
  // Comma-separated: MailApp.sendEmail sends to every address listed.
  notifyEmail: 'thecallroombydc@gmail.com,redmelitante@gmail.com',
  calendarId: '43261ef8e230713b8d282462c5ef2f328d84167e31f497ee66df7df1988c0571@group.calendar.google.com',

  // null = no designated day off. Set 0-6 (0=Sunday) to flag one weekday
  // as normally closed. This does NOT block booking that day — it only
  // adds a heads-up message to the response so the widget can show the
  // customer something like "we're normally closed this day" while
  // still letting them submit the request. See getAvailability() below.
  closedWeekday: null,

  // Business hours the cart can be booked. Time slots are generated
  // from these three values at request time — to change hours or slot
  // length, edit these, nothing else.
  //   start / end : 24-hour "HH:MM". `end` is when the LAST slot ends,
  //                 not when it starts (e.g. end: '20:30' with 30-
  //                 minute slots means the last bookable slot is
  //                 8:00 PM–8:30 PM).
  //   slotMinutes : length of each slot, in minutes.
  bookingHours: {
    start: '07:00',
    end: '20:30',
    slotMinutes: 30,
  },
};

/* ================= Web app entry points ================= */

function doGet(e) {
  try {
    const action = e.parameter.action;
    if (action === 'availability') {
      const date = e.parameter.date; // 'YYYY-MM-DD'
      return jsonOutput(getAvailability(date));
    }
    if (action === 'settings') {
      return jsonOutput(publicSettings_());
    }
    if (action === 'status') {
      return jsonOutput(orderStatus_(e.parameter.no, e.parameter.token));
    }
    if (action === 'packages') {
      // Kept for backward compatibility with older widget builds — only
      // returns time slots now. Package tiers live in WordPress (see the
      // note at the top of this file).
      return jsonOutput({ sessions: buildTimeSlots() });
    }
    return jsonOutput({ error: 'Unknown action' });
  } catch (err) {
    return jsonOutput({ error: String(err) });
  }
}

function doPost(e) {
  try {
    const raw = e.postData && e.postData.contents;
    if (!raw || raw.length > 6000000) return jsonOutput({ error: 'BAD_REQUEST' });
    const body = JSON.parse(raw);
    if (body.action === 'book') {
      return jsonOutput(createBookingRequest(body));
    }
    if (body.action === 'order') {
      return jsonOutput(createOrderRequest(body));
    }
    if (body.action === 'cancel') {
      return jsonOutput(cancelBookingRequest(body));
    }
    if (body.action === 'reserve') {
      return jsonOutput(reserveOrderNo_());
    }
    if (body.action === 'staff') {
      return jsonOutput(staffRequest_(body));
    }
    return jsonOutput({ error: 'Unknown action' });
  } catch (err) {
    return jsonOutput({ error: String(err) });
  }
}

function jsonOutput(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ================= Availability ================= */

function getAvailability(dateStr) {
  if (!dateStr) return { error: 'Missing date' };

  const date = parseDateOnly(dateStr);
  const slots = buildTimeSlots();

  // Neither the date nor the time slots are ever blocked — every slot
  // is offered for every date, regardless of what's already on the
  // calendar or whether this is the business's usual day off. Staff
  // resolve any overlapping or off-day requests by phone, so there's
  // nothing here to filter out or turn away.
  if (CONFIG.closedWeekday !== null && date.getDay() === CONFIG.closedWeekday) {
    return {
      sessions: slots,
      message: "We're normally closed this day, but go ahead and request a time — we'll call to confirm.",
    };
  }

  return { sessions: slots };
}

/* ================= Booking creation ================= */

function createBookingRequest(body) {
  const date = body.date;
  const sessionId = body.session;
  // The widget sends both the package id (for its own bookkeeping) and
  // the package label (what to actually show/record) — packages
  // themselves are configured in WordPress, not in this file.
  const packageLabel = (body.packageLabel || body.package || '').toString().trim();
  const guestCount = body.guestCount;
  const location = body.location;
  const name = body.name;
  const phone = body.phone;
  const note = body.note;

  if (!date || !sessionId || !packageLabel || !location || !name || !phone) {
    return { error: 'MISSING_FIELDS', message: 'Please fill in the event location, your name, and phone number.' };
  }

  const slot = buildTimeSlots().filter(function (s) { return s.id === sessionId; })[0];
  if (!slot) return { error: 'INVALID_SESSION', message: 'Please pick a valid time.' };

  const parsedDate = parseDateOnly(date);
  const slotStart = combineDateAndTime(parsedDate, slot.startTime);
  const slotEnd = combineDateAndTime(parsedDate, slot.endTime);

  const cal = CalendarApp.getCalendarById(CONFIG.calendarId);
  if (!cal) return { error: 'CONFIG_ERROR', message: 'Booking system is misconfigured. Please contact us directly.' };

  // Intentionally no "is this slot already taken" check — time slots
  // are not exclusive. Every request becomes its own PENDING event, and
  // if two requests land on the same slot, both events show up on the
  // calendar (overlapping) so staff can see and resolve it by phone.
  const title = 'PENDING - ' + name + ' (' + packageLabel + ')';
  const descriptionLines = [
    'Package: ' + packageLabel,
    'Guest count: ' + (guestCount || 'not specified'),
    'Location: ' + location,
    'Phone: ' + phone,
    note ? ('Note from customer: ' + note) : '',
    '',
    'Status: Waiting for phone confirmation.',
  ].filter(function (line) { return line !== ''; });

  const event = cal.createEvent(title, slotStart, slotEnd, { description: descriptionLines.join('\n'), location: location });
  event.setColor(CalendarApp.EventColor.YELLOW);

  // A random code, stored only on this calendar event and in the customer's
  // browser, lets the customer cancel this booking from the website's
  // My account page (see cancelBookingRequest below).
  const cancelToken = Utilities.getUuid();
  event.setTag('cancelToken', cancelToken);
  event.setTag('status', 'pending');

  notifyStaff(name, phone, date, slot.label, packageLabel, guestCount, location, note);

  return {
    success: true,
    message: 'Request received! We will call you shortly to confirm your booking.',
    bookingId: event.getId(),
    cancelToken: cancelToken,
  };
}

function notifyStaff(name, phone, date, sessionLabel, packageLabel, guestCount, location, note) {
  const subject = 'New booking request: ' + name + ' — ' + date + ' (' + sessionLabel + ')';
  const bodyLines = [
    'A new pending booking request came in:',
    '',
    'Customer: ' + name,
    'Phone: ' + phone,
    'Date: ' + date,
    'Time: ' + sessionLabel,
    'Package: ' + packageLabel,
    'Guest count: ' + (guestCount || 'not specified'),
    'Location: ' + location,
    note ? ('Note: ' + note) : '',
    '',
    'Note: time slots are not exclusive — check the calendar for this date/time',
    'in case another request came in for the same slot, and confirm with both',
    'customers as needed. Then update the calendar event (rename it, change its',
    'color, or drag its edges to resize) as usual.',
  ].filter(function (line) { return line !== ''; });

  MailApp.sendEmail(CONFIG.notifyEmail, subject, bodyLines.join('\n'));
}

/* ================= Booking cancellation ================= */

// Called from the website's My account page. Needs the bookingId and the
// cancelToken returned when the booking was made, so only the customer who
// made the booking can cancel it. The event is kept on the calendar, renamed
// "CANCELLED - …" and colored red, and staff get an email.
function cancelBookingRequest(body) {
  const bookingId = sanitize(body.bookingId, 300);
  const cancelToken = sanitize(body.cancelToken, 100);
  const reason = sanitize(body.reason, 500);

  if (!bookingId || !cancelToken) {
    return { error: 'MISSING_FIELDS', message: 'This booking can\'t be cancelled online. Please call or message us.' };
  }

  const cal = CalendarApp.getCalendarById(CONFIG.calendarId);
  if (!cal) return { error: 'CONFIG_ERROR', message: 'Booking system is misconfigured. Please contact us directly.' };

  let event = null;
  try {
    event = cal.getEventById(bookingId);
  } catch (err) {
    event = null;
  }
  // Same answer for "no such booking" and "wrong code", so codes can't be guessed.
  if (!event || event.getTag('cancelToken') !== cancelToken) {
    return { error: 'NOT_FOUND', message: 'We couldn\'t find this booking. Please call or message us to cancel.' };
  }

  if (event.getTag('status') === 'cancelled') {
    return { success: true, message: 'This booking was already cancelled.' };
  }
  if (event.getStartTime().getTime() < Date.now()) {
    return { error: 'TOO_LATE', message: 'This booking date has passed. Please call or message us.' };
  }

  const oldTitle = event.getTitle();
  const cancelledAt = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd h:mm a');
  event.setTitle('CANCELLED - ' + oldTitle.replace(/^(PENDING|CONFIRMED|CANCELLED)\s*-\s*/i, ''));
  event.setColor(CalendarApp.EventColor.RED);
  event.setDescription(
    'CANCELLED by the customer on the website (' + cancelledAt + ').' +
    (reason ? '\nReason: ' + reason : '') + '\n\n' + event.getDescription()
  );
  event.setTag('status', 'cancelled');

  const when = Utilities.formatDate(event.getStartTime(), Session.getScriptTimeZone(), 'yyyy-MM-dd h:mm a');
  const subject = oneLine('Booking cancelled by customer: ' + oldTitle.replace(/^(PENDING|CONFIRMED)\s*-\s*/i, '') + ' — ' + when);
  const bodyLines = [
    'A customer cancelled their coffee cart booking on the website.',
    '',
    'Booking: ' + oldTitle,
    'Date/time: ' + when,
    reason ? ('Reason: ' + reason) : '',
    '',
    'The calendar event is now marked CANCELLED (red). Delete it whenever you like.',
    '',
    'Booking details:',
    event.getDescription(),
  ].filter(function (line, i, arr) { return line !== '' || (arr[i - 1] !== '' && arr[i - 1] !== undefined); });

  MailApp.sendEmail(CONFIG.notifyEmail, subject, bodyLines.join('\n'));

  return { success: true, message: 'Your booking request has been cancelled.' };
}

/* ================= Orders: pickup + in-hospital delivery ================= */
//
// Orders are stored in a Google Sheet (tabs: Orders, Settings, Departments,
// Floors, Report). Run setup() once from the editor: it creates the Sheet,
// seeds the settings and placeholder lists, creates the staff key and checks
// the receipts folder. The owner then edits Settings / Departments / Floors in
// the Sheet — no code change needed.
//
// Statuses
//   delivery: checking (QR payment to check) | new (cash) → preparing →
//             out_for_delivery → delivered   (+ issue)
//   pickup:   checking → preparing → ready → picked_up   (+ issue)
// Payment
//   qrph_manual:       checking → confirmed   (staff match amount + Ref No.)
//   cash_on_delivery:  cod_due → collected    (when delivered)

const ORDERS = {
  sheetName: 'Orders',
  prefix: 'CR-',
  firstNumber: 1001,
  // Private Drive folder for receipt screenshots. The script owner needs edit access.
  receiptsFolderId: '1FM5SnPUdqiIb_3hFnmqkB_U6XNWKRZAx',
  timeZone: 'Asia/Manila',
  maxProofBytes: 4 * 1024 * 1024,
};

const ORDER_COLUMNS = [
  'orderNo', 'createdAt', 'mode', 'status', 'paymentMethod', 'paymentStatus', 'paymentRef', 'refDuplicateOf',
  'proofFileId', 'total', 'name', 'phone', 'email', 'notifyBySms', 'items', 'recipientName', 'department', 'floor',
  'roomStation', 'notes', 'slot', 'slotLabel', 'trackToken', 'paidAt', 'preparingAt', 'outAt', 'readyAt',
  'deliveredAt', 'issueAt', 'minutesToDeliver', 'itemsJson',
];

const SETTINGS_DEFAULTS = [
  ['delivery_enabled', 'TRUE', 'Pause switch. FALSE hides delivery at checkout (the staff screen button changes this too).'],
  ['delivery_days', 'Mon,Tue,Wed,Thu,Fri,Sat', 'Days delivery runs (Mon,Tue,Wed,Thu,Fri,Sat,Sun).'],
  ['delivery_start', '06:30', 'First delivery time, 24-hour HH:MM, Manila time.'],
  ['delivery_end', '16:00', 'Delivery stops at this time, 24-hour HH:MM.'],
  ['slot_minutes', '15', 'Length of each delivery slot, in minutes.'],
  ['max_per_slot', '6', 'Most delivery orders accepted per slot. Full slots are not offered.'],
  ['asap_minutes', '20', 'Promised time for ASAP delivery, in minutes.'],
  ['qr_account_name', 'R** AD***N M. · GCash', 'Account name shown under the QR code at checkout.'],
];

const PLACEHOLDER_DEPARTMENTS = ['Admitting', 'Emergency Room (front desk only)', 'Pediatrics ward', 'OB-Gyne ward', 'Medical ward',
  'Surgical ward', 'Laboratory', 'Radiology', 'Pharmacy', 'Doctors’ clinics', 'Administration', 'Other (write it in the notes)'];
const PLACEHOLDER_FLOORS = ['Ground floor', '2nd floor (same floor as the shop)', '3rd floor', '4th floor', '5th floor'];

const STATUS_TIME_COLUMN = { preparing: 'preparingAt', out_for_delivery: 'outAt', ready: 'readyAt', delivered: 'deliveredAt', picked_up: 'deliveredAt', issue: 'issueAt' };
const NEXT_STATUS = {
  delivery: { checking: 'preparing', new: 'preparing', preparing: 'out_for_delivery', out_for_delivery: 'delivered' },
  pickup: { checking: 'preparing', new: 'preparing', preparing: 'ready', ready: 'picked_up' },
};

/* ---------- Setup (run once from the editor) ---------- */

function setup() {
  const props = PropertiesService.getScriptProperties();
  let ss = null;
  const existing = props.getProperty('SHEET_ID');
  if (existing) {
    try { ss = SpreadsheetApp.openById(existing); } catch (err) { ss = null; }
  }
  if (!ss) {
    ss = SpreadsheetApp.create('The Callroom — Orders & Delivery');
    props.setProperty('SHEET_ID', ss.getId());
  }
  const ensure = function (name) { return ss.getSheetByName(name) || ss.insertSheet(name); };

  const orders = ensure(ORDERS.sheetName);
  if (orders.getLastRow() === 0) {
    orders.appendRow(ORDER_COLUMNS);
    orders.setFrozenRows(1);
    orders.getRange(1, 1, 1, ORDER_COLUMNS.length).setFontWeight('bold');
  }

  const settings = ensure('Settings');
  if (settings.getLastRow() === 0) {
    settings.getRange(1, 1, 1, 3).setValues([['key', 'value', 'what it does']]).setFontWeight('bold');
    settings.getRange(2, 2, SETTINGS_DEFAULTS.length, 1).setNumberFormat('@'); // keep "06:30" as text
    settings.getRange(2, 1, SETTINGS_DEFAULTS.length, 3).setValues(SETTINGS_DEFAULTS);
    settings.setFrozenRows(1);
  }

  const seedList = function (name, header, values) {
    const sh = ensure(name);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1).setValue(header).setFontWeight('bold');
      sh.getRange(2, 1, values.length, 1).setValues(values.map(function (v) { return [v]; }));
      sh.setFrozenRows(1);
    }
  };
  seedList('Departments', 'Department (PLACEHOLDER list — replace with the hospital’s, one per row)', PLACEHOLDER_DEPARTMENTS);
  seedList('Floors', 'Floor (PLACEHOLDER list — replace with the hospital’s, one per row)', PLACEHOLDER_FLOORS);

  const report = ensure('Report');
  if (report.getLastRow() === 0) {
    const c = function (name) { return 'Col' + (ORDER_COLUMNS.indexOf(name) + 1); };
    const src = ORDERS.sheetName + '!A:' + columnLetter(ORDER_COLUMNS.length);
    report.getRange('A1').setValue('Deliveries per day').setFontWeight('bold');
    report.getRange('A2').setFormula('=QUERY({' + src + '},"select toDate(' + c('createdAt') + '), count(' + c('orderNo') + '), avg(' + c('minutesToDeliver') + ') where ' + c('mode') + '=\'delivery\' and ' + c('status') + '=\'delivered\' group by toDate(' + c('createdAt') + ') order by toDate(' + c('createdAt') + ') desc label toDate(' + c('createdAt') + ') \'Day\', count(' + c('orderNo') + ') \'Delivered\', avg(' + c('minutesToDeliver') + ') \'Avg minutes\'",1)');
    report.getRange('E1').setValue('Top departments').setFontWeight('bold');
    report.getRange('E2').setFormula('=QUERY({' + src + '},"select ' + c('department') + ', count(' + c('orderNo') + ') where ' + c('mode') + '=\'delivery\' group by ' + c('department') + ' order by count(' + c('orderNo') + ') desc label ' + c('department') + ' \'Department\', count(' + c('orderNo') + ') \'Orders\'",1)');
    report.getRange('H1').setValue('Busiest hours (all orders)').setFontWeight('bold');
    report.getRange('H2').setFormula('=QUERY({' + src + '},"select hour(' + c('createdAt') + '), count(' + c('orderNo') + ') where ' + c('orderNo') + ' is not null group by hour(' + c('createdAt') + ') order by hour(' + c('createdAt') + ') label hour(' + c('createdAt') + ') \'Hour\', count(' + c('orderNo') + ') \'Orders\'",1)');
  }

  const blank = ss.getSheetByName('Sheet1');
  if (blank && ss.getSheets().length > 1 && blank.getLastRow() === 0) ss.deleteSheet(blank);

  if (!props.getProperty('STAFF_KEY')) props.setProperty('STAFF_KEY', Utilities.getUuid().replace(/-/g, '').slice(0, 20));

  let folderNote;
  try {
    folderNote = 'Receipts folder OK: ' + DriveApp.getFolderById(ORDERS.receiptsFolderId).getName();
  } catch (err) {
    folderNote = 'Cannot open the receipts folder (' + err + '). Share it with this account as Editor.';
  }

  console.log('Sheet: ' + ss.getUrl());
  console.log('Staff key (enter it once on /staff/deliveries): ' + props.getProperty('STAFF_KEY'));
  console.log(folderNote);
  return { sheetUrl: ss.getUrl(), staffKey: props.getProperty('STAFF_KEY'), folder: folderNote };
}

/* ---------- Sheet helpers ---------- */

function openSheet_() {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('Run setup() first');
  return SpreadsheetApp.openById(id);
}

function columnLetter(n) {
  let s = '';
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

function readOrders_(ss, maxRows) {
  const sh = ss.getSheetByName(ORDERS.sheetName);
  const last = sh.getLastRow();
  if (last < 2) return [];
  const start = Math.max(2, last - (maxRows || 600) + 1);
  const values = sh.getRange(start, 1, last - start + 1, ORDER_COLUMNS.length).getValues();
  return values.map(function (row, i) {
    const o = { _row: start + i };
    ORDER_COLUMNS.forEach(function (k, j) { o[k] = row[j]; });
    return o;
  });
}

function writeOrderFields_(ss, row, fields) {
  const sh = ss.getSheetByName(ORDERS.sheetName);
  Object.keys(fields).forEach(function (k) {
    const col = ORDER_COLUMNS.indexOf(k) + 1;
    if (col > 0) sh.getRange(row, col).setValue(fields[k]);
  });
}

function manilaDay_(d) { return Utilities.formatDate(d, ORDERS.timeZone, 'yyyy-MM-dd'); }
function manilaTime_(d) { return Utilities.formatDate(d, ORDERS.timeZone, 'h:mm a'); }

/* ---------- Settings ---------- */

function readSettings_(ss) {
  const cache = CacheService.getScriptCache();
  const cached = cache.get('settings');
  if (cached) return JSON.parse(cached);
  const kv = {};
  const sh = ss.getSheetByName('Settings');
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 2).getDisplayValues().forEach(function (r) { if (r[0]) kv[String(r[0]).trim()] = String(r[1]).trim(); });
  }
  const list = function (name) {
    const s = ss.getSheetByName(name);
    if (!s || s.getLastRow() < 2) return [];
    return s.getRange(2, 1, s.getLastRow() - 1, 1).getDisplayValues().map(function (r) { return sanitize(r[0], 80); }).filter(function (v) { return v; });
  };
  const num = function (k, d) { const n = parseInt(kv[k], 10); return isFinite(n) && n > 0 ? n : d; };
  const settings = {
    deliveryEnabled: String(kv.delivery_enabled || 'TRUE').toUpperCase() !== 'FALSE',
    deliveryDays: (kv.delivery_days || 'Mon,Tue,Wed,Thu,Fri,Sat').split(',').map(function (d) { return d.trim().slice(0, 3); }),
    deliveryStart: /^\d{1,2}:\d{2}$/.test(kv.delivery_start || '') ? kv.delivery_start : '06:30',
    deliveryEnd: /^\d{1,2}:\d{2}$/.test(kv.delivery_end || '') ? kv.delivery_end : '16:00',
    slotMinutes: num('slot_minutes', 15),
    maxPerSlot: num('max_per_slot', 6),
    asapMinutes: num('asap_minutes', 20),
    qrAccountName: sanitize(kv.qr_account_name, 80),
    departments: list('Departments'),
    floors: list('Floors'),
  };
  cache.put('settings', JSON.stringify(settings), 30);
  return settings;
}

function setSetting_(ss, key, value) {
  const sh = ss.getSheetByName('Settings');
  const keys = sh.getRange(2, 1, Math.max(1, sh.getLastRow() - 1), 1).getValues().map(function (r) { return String(r[0]); });
  const i = keys.indexOf(key);
  if (i >= 0) sh.getRange(i + 2, 2).setValue(value);
  else sh.appendRow([key, value, '']);
  CacheService.getScriptCache().remove('settings');
}

// Delivery slots for today ("HH:MM", Manila time), with how many are booked.
function deliverySlotState_(ss, settings, now) {
  const day = manilaDay_(now);
  const nowMin = timeStrToMinutes(Utilities.formatDate(now, ORDERS.timeZone, 'HH:mm'));
  const dow = Utilities.formatDate(now, ORDERS.timeZone, 'EEE');
  const start = timeStrToMinutes(settings.deliveryStart);
  const end = timeStrToMinutes(settings.deliveryEnd);
  const step = settings.slotMinutes;
  const openDay = settings.deliveryDays.indexOf(dow) >= 0;
  const open = settings.deliveryEnabled && openDay && nowMin >= start && nowMin < end;

  const counts = {};
  readOrders_(ss, 400).forEach(function (o) {
    if (o.mode !== 'delivery' || !(o.createdAt instanceof Date) || manilaDay_(o.createdAt) !== day) return;
    if (o.status === 'issue') return;
    const key = String(o.slot).slice(0, 5);
    counts[key] = (counts[key] || 0) + 1;
  });
  const roundUp = function (m) { return Math.ceil(m / step) * step; };
  const asapSlot = minutesToTimeStr(Math.max(start, roundUp(nowMin + settings.asapMinutes)));
  const slots = [];
  for (let m = Math.max(start, roundUp(nowMin + settings.asapMinutes)); m < end; m += step) {
    const t = minutesToTimeStr(m);
    slots.push({ time: t, label: formatTime12h(t), full: (counts[t] || 0) >= settings.maxPerSlot });
  }
  return {
    open: open,
    paused: !settings.deliveryEnabled,
    asapSlot: asapSlot,
    asapFull: (counts[asapSlot] || 0) >= settings.maxPerSlot || timeStrToMinutes(asapSlot) >= end,
    slots: open ? slots : [],
  };
}

function publicSettings_() {
  const ss = openSheet_();
  const s = readSettings_(ss);
  const state = deliverySlotState_(ss, s, new Date());
  return {
    delivery: {
      open: state.open, paused: state.paused, days: s.deliveryDays, start: s.deliveryStart, end: s.deliveryEnd,
      slotMinutes: s.slotMinutes, asapMinutes: s.asapMinutes, asapAvailable: state.open && !state.asapFull,
      slots: state.slots.filter(function (x) { return !x.full; }).map(function (x) { return x.time; }),
      departments: s.departments, floors: s.floors,
    },
    qrAccountName: s.qrAccountName,
  };
}

/* ---------- Order numbers ---------- */

function reserveOrderNo_() {
  throttle_('reserve', 150);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const props = PropertiesService.getScriptProperties();
    const n = Math.max(ORDERS.firstNumber, parseInt(props.getProperty('ORDER_SEQ') || '0', 10) + 1);
    props.setProperty('ORDER_SEQ', String(n));
    return { success: true, orderNo: ORDERS.prefix + n };
  } finally {
    lock.releaseLock();
  }
}

// Simple abuse limit per action: at most `max` calls per 10 minutes across the site.
function throttle_(name, max) {
  const cache = CacheService.getScriptCache();
  const key = 'rate-' + name + '-' + Math.floor(Date.now() / 600000);
  const n = Number(cache.get(key) || 0) + 1;
  if (n > max) throw new Error('Too many requests, please try again in a few minutes');
  cache.put(key, String(n), 900);
}

/* ---------- Placing an order ---------- */

function createOrderRequest(body) {
  const o = (body.order && typeof body.order === 'object') ? body.order : body;
  throttle_('order', 80);

  const mode = o.mode === 'delivery' ? 'delivery' : 'pickup';
  const name = sanitize(o.name, 100);
  const phone = sanitize(o.phone, 30);
  const email = sanitize(o.email, 120);
  const notify = o.notify === true || o.notify === 'true';
  const items = (Array.isArray(o.items) ? o.items : []).slice(0, 50).map(function (i) {
    return {
      name: sanitize(i && i.name, 80),
      qty: Math.max(1, Math.min(99, parseInt(i && i.qty, 10) || 1)),
      options: sanitize(i && (i.opts || i.options), 150),
      total: toAmount(i && (i.total !== undefined ? i.total : i.price)),
    };
  }).filter(function (i) { return i.name; });
  const total = toAmount(o.total);

  if (!name || !phone || !items.length) {
    return { error: 'MISSING_FIELDS', message: 'Please provide your name, phone number, and order items.' };
  }

  const pay = (o.payment && typeof o.payment === 'object') ? o.payment : {};
  // Older site versions send no payment block: the customer pays at the kiosk.
  let method = pay.method === 'cash_on_delivery' ? 'cash_on_delivery' : (pay.method === 'qrph_manual' ? 'qrph_manual' : 'pay_at_kiosk');
  if (method === 'cash_on_delivery' && mode !== 'delivery') {
    return { error: 'INVALID_PAYMENT', message: 'Cash on delivery is only for delivery orders.' };
  }
  const ref = sanitize(pay.ref, 40);
  if (method === 'qrph_manual' && ref.replace(/\D/g, '').length < 6) {
    return { error: 'MISSING_REF', message: 'Please enter the reference number from your payment receipt.' };
  }

  let ss = null;
  try { ss = openSheet_(); } catch (err) { ss = null; }
  const now = new Date();
  if (!ss) {
    // Not set up yet (setup() hasn't been run): never lose an order — email it like before.
    if (mode === 'delivery') return { error: 'DELIVERY_UNAVAILABLE', message: 'Delivery isn\u2019t available yet. You can still order for pickup.' };
    const fallbackNo = /^CR-\d{3,6}$/.test(sanitize(o.no, 20)) ? sanitize(o.no, 20) : reserveOrderNo_().orderNo;
    notifyStaffOrder_({ orderNo: fallbackNo, mode: mode, name: name, phone: phone, email: email, slotLabel: [sanitize(o.when, 20), sanitize(o.slot, 30)].filter(function (v) { return v; }).join(', '),
      paymentMethod: method, paymentRef: ref, paymentStatus: method === 'qrph_manual' ? 'checking' : '', total: total === null ? '' : total, refDuplicateOf: '', proofFileId: '' }, items, sanitize(o.fulfillment, 100));
    return { success: true, message: 'Order received!', orderNo: fallbackNo };
  }
  const d = (o.delivery && typeof o.delivery === 'object') ? o.delivery : {};
  let delivery = null;
  if (mode === 'delivery') {
    const settings = readSettings_(ss);
    const state = deliverySlotState_(ss, settings, now);
    if (!state.open) {
      return { error: 'DELIVERY_UNAVAILABLE', message: 'Delivery isn’t available right now (' + settings.deliveryStart + '–' + settings.deliveryEnd + ', ' + settings.deliveryDays.join(', ') + '). You can still order for pickup.' };
    }
    const asap = String(d.slot || 'asap') === 'asap';
    const slotTime = asap ? state.asapSlot : String(d.slot).replace(/^.*T(\d{2}:\d{2}).*$/, '$1');
    const slotInfo = state.slots.filter(function (x) { return x.time === slotTime; })[0];
    if (asap ? state.asapFull : (!slotInfo || slotInfo.full)) {
      return { error: 'SLOT_FULL', message: 'That delivery time just filled up. Please pick another time.' };
    }
    delivery = {
      recipientName: sanitize(d.recipient_name, 100) || name,
      department: sanitize(d.department, 80),
      floor: sanitize(d.floor, 60),
      roomStation: sanitize(d.room_station, 80),
      notes: sanitize(d.notes, 300),
      slot: slotTime,
      slotLabel: asap ? 'ASAP · ~' + settings.asapMinutes + ' min' : formatTime12h(slotTime) + ' slot',
    };
    if (!delivery.department || !delivery.floor || !delivery.roomStation) {
      return { error: 'MISSING_FIELDS', message: 'Please fill in the department, floor and room or station.' };
    }
  }

  // Order number: reserved earlier (shown in the QR payment steps) or a new one.
  let orderNo = sanitize(o.no, 20);
  if (!/^CR-\d{3,6}$/.test(orderNo)) orderNo = reserveOrderNo_().orderNo;

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  let refDuplicateOf = '';
  try {
    const recent = readOrders_(ss, 2000);
    if (recent.some(function (r) { return r.orderNo === orderNo; })) {
      return { error: 'DUPLICATE_ORDER', message: 'This order was already placed.' };
    }
    if (method === 'qrph_manual') {
      const norm = ref.replace(/\D/g, '');
      refDuplicateOf = recent.filter(function (r) { return String(r.paymentRef).replace(/\D/g, '') === norm; })
        .map(function (r) { return r.orderNo; }).join(', ');
    }

    let proofFileId = '';
    if (method === 'qrph_manual' && pay.proof) proofFileId = saveProof_(pay.proof, orderNo);

    const status = method === 'qrph_manual' ? 'checking' : (mode === 'delivery' ? 'new' : 'new');
    const paymentStatus = method === 'qrph_manual' ? 'checking' : (method === 'cash_on_delivery' ? 'cod_due' : 'pay_at_kiosk');
    const itemsText = items.map(function (i) { return i.qty + ' × ' + i.name + (i.options ? ' (' + i.options + ')' : ''); }).join('\n');
    const pickupLabel = [sanitize(o.when, 20), sanitize(o.slot, 30)].filter(function (v) { return v; }).join(', ');
    const record = {
      orderNo: orderNo, createdAt: now, mode: mode, status: status, paymentMethod: method, paymentStatus: paymentStatus,
      paymentRef: ref, refDuplicateOf: refDuplicateOf, proofFileId: proofFileId, total: total === null ? '' : total,
      name: name, phone: phone, email: email, notifyBySms: notify ? 'yes' : 'no', items: itemsText,
      recipientName: delivery ? delivery.recipientName : '', department: delivery ? delivery.department : '',
      floor: delivery ? delivery.floor : '', roomStation: delivery ? delivery.roomStation : '', notes: delivery ? delivery.notes : sanitize(o.note, 300),
      slot: delivery ? delivery.slot : '', slotLabel: delivery ? delivery.slotLabel : pickupLabel,
      trackToken: Utilities.getUuid().replace(/-/g, '').slice(0, 16),
      paidAt: '', preparingAt: '', outAt: '', readyAt: '', deliveredAt: '', issueAt: '', minutesToDeliver: '',
      itemsJson: JSON.stringify(items),
    };
    ss.getSheetByName(ORDERS.sheetName).appendRow(ORDER_COLUMNS.map(function (k) { return record[k]; }));

    notifyStaffOrder_(record, items, sanitize(o.fulfillment, 100));
    if (status === 'new') notifyCustomer_(record, 'confirmed');

    return {
      success: true,
      message: 'Order received!',
      orderNo: orderNo,
      trackToken: record.trackToken,
      status: status,
      paymentStatus: paymentStatus,
    };
  } finally {
    lock.releaseLock();
  }
}

function saveProof_(dataUrl, orderNo) {
  const m = /^data:(image\/(png|jpeg|webp|heic|heif));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl));
  if (!m) return '';
  const bytes = Utilities.base64Decode(m[3]);
  if (bytes.length > ORDERS.maxProofBytes) return '';
  const ext = m[2] === 'jpeg' ? 'jpg' : m[2];
  const file = DriveApp.getFolderById(ORDERS.receiptsFolderId)
    .createFile(Utilities.newBlob(bytes, m[1], orderNo + '-receipt.' + ext));
  return file.getId();
}

/* ---------- Customer tracking ---------- */

function orderStatus_(no, token) {
  no = sanitize(no, 20); token = sanitize(token, 40);
  if (!no || !token) return { error: 'NOT_FOUND', message: 'Order not found.' };
  const o = readOrders_(openSheet_(), 2000).filter(function (r) { return r.orderNo === no; })[0];
  if (!o || o.trackToken !== token) return { error: 'NOT_FOUND', message: 'Order not found.' };
  const t = function (v) { return v instanceof Date ? manilaTime_(v) : ''; };
  return {
    success: true, orderNo: o.orderNo, mode: o.mode, status: o.status, paymentMethod: o.paymentMethod, paymentStatus: o.paymentStatus,
    times: { received: t(o.createdAt), payment: t(o.paidAt), preparing: t(o.preparingAt), out: t(o.outAt), ready: t(o.readyAt), delivered: t(o.deliveredAt), issue: t(o.issueAt) },
  };
}

/* ---------- Staff ---------- */

function staffRequest_(body) {
  const key = PropertiesService.getScriptProperties().getProperty('STAFF_KEY');
  if (!key || sanitize(body.staffKey, 60) !== key) return { error: 'UNAUTHORIZED', message: 'Staff key not accepted.' };
  const op = body.op;
  const ss = openSheet_();
  if (op === 'list') return staffList_(ss);
  if (op === 'update') return staffUpdate_(ss, sanitize(body.orderNo, 20), sanitize(body.to, 30));
  if (op === 'pause') { setSetting_(ss, 'delivery_enabled', body.paused ? 'FALSE' : 'TRUE'); return { success: true, paused: !!body.paused }; }
  if (op === 'proof') return staffProof_(ss, sanitize(body.orderNo, 20));
  return { error: 'Unknown action' };
}

function staffList_(ss) {
  const now = new Date();
  const day = manilaDay_(now);
  const settings = readSettings_(ss);
  const orders = readOrders_(ss, 600).filter(function (o) { return o.createdAt instanceof Date && manilaDay_(o.createdAt) === day; }).map(function (o) {
    const iso = function (v) { return v instanceof Date ? v.toISOString() : ''; };
    return {
      orderNo: o.orderNo, mode: o.mode, status: o.status, createdAt: iso(o.createdAt), paymentMethod: o.paymentMethod,
      paymentStatus: o.paymentStatus, paymentRef: o.paymentRef, refDuplicateOf: o.refDuplicateOf, hasProof: !!o.proofFileId,
      total: o.total, name: o.name, phone: o.phone, items: o.items, recipientName: o.recipientName, department: o.department,
      floor: o.floor, roomStation: o.roomStation, notes: o.notes, slotLabel: o.slotLabel, minutesToDeliver: o.minutesToDeliver,
      deliveredAt: iso(o.deliveredAt),
    };
  });
  return { success: true, now: now.toISOString(), paused: !settings.deliveryEnabled, deliveryStart: settings.deliveryStart, deliveryEnd: settings.deliveryEnd, orders: orders };
}

function staffUpdate_(ss, orderNo, to) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const o = readOrders_(ss, 2000).filter(function (r) { return r.orderNo === orderNo; })[0];
    if (!o) return { error: 'NOT_FOUND', message: 'Order not found.' };
    const allowedNext = (NEXT_STATUS[o.mode] || {})[o.status];
    if (to !== 'issue' && to !== allowedNext) return { error: 'BAD_STATUS', message: 'That order has already moved on. Refresh the list.' };
    const now = new Date();
    const fields = { status: to };
    if (STATUS_TIME_COLUMN[to]) fields[STATUS_TIME_COLUMN[to]] = now;
    if ((o.status === 'checking') && to === 'preparing') { fields.paymentStatus = 'confirmed'; fields.paidAt = now; }
    if (to === 'delivered' || to === 'picked_up') {
      if (o.paymentMethod === 'cash_on_delivery') { fields.paymentStatus = 'collected'; fields.paidAt = now; }
      if (o.createdAt instanceof Date) fields.minutesToDeliver = Math.round((now.getTime() - o.createdAt.getTime()) / 60000);
    }
    writeOrderFields_(ss, o._row, fields);
    const updated = Object.assign({}, o, fields);
    if (o.status === 'checking' && to === 'preparing') notifyCustomer_(updated, 'confirmed');
    if (to === 'out_for_delivery') notifyCustomer_(updated, 'out_for_delivery');
    if (to === 'delivered') notifyCustomer_(updated, 'delivered');
    if (to === 'ready') notifyCustomer_(updated, 'ready');
    return { success: true, orderNo: orderNo, status: to };
  } finally {
    lock.releaseLock();
  }
}

function staffProof_(ss, orderNo) {
  const o = readOrders_(ss, 2000).filter(function (r) { return r.orderNo === orderNo; })[0];
  if (!o || !o.proofFileId) return { error: 'NOT_FOUND', message: 'No receipt screenshot for this order.' };
  const blob = DriveApp.getFileById(o.proofFileId).getBlob();
  return { success: true, dataUrl: 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes()) };
}

/* ---------- Notifications ---------- */

function payLine_(o) {
  const amount = o.total !== '' && o.total !== null ? '₱' + Number(o.total).toFixed(2) : '';
  if (o.paymentMethod === 'qrph_manual') return 'QR Ph · Ref ' + o.paymentRef + (amount ? ' · ' + amount : '') + (o.paymentStatus === 'confirmed' ? ' (confirmed)' : ' — CHECK THE PAYMENT');
  if (o.paymentMethod === 'cash_on_delivery') return 'Cash on delivery · collect ' + amount;
  return 'Pay at the kiosk' + (amount ? ' · ' + amount : '');
}

function notifyStaffOrder_(o, items, fulfillmentNote) {
  const delivery = o.mode === 'delivery';
  const subject = (delivery ? 'New DELIVERY order ' : 'New pickup order ') + o.orderNo + ': ' + o.name + (o.slotLabel ? ' — ' + o.slotLabel : '') +
    (o.paymentMethod === 'qrph_manual' ? ' · check QR payment' : '');
  const lines = ['A new ' + (delivery ? 'in-hospital delivery' : 'pickup') + ' order came in:', '', 'Order no.: ' + o.orderNo, 'Customer: ' + o.name, 'Phone: ' + o.phone, 'Email: ' + (o.email || 'not provided')];
  if (delivery) {
    lines.push('Deliver to: ' + o.recipientName, 'Where: ' + o.department + ' · ' + o.floor + ' · ' + o.roomStation, 'When: ' + o.slotLabel);
    if (o.notes) lines.push('Notes for the runner: ' + o.notes);
  } else {
    lines.push('Fulfillment: ' + (fulfillmentNote || 'Pickup') + (o.slotLabel ? ' — ' + o.slotLabel : ''));
  }
  lines.push('Payment: ' + payLine_(o));
  if (o.refDuplicateOf) lines.push('WARNING: this reference number was already used on ' + o.refDuplicateOf + '. Check the account carefully.');
  if (o.proofFileId) lines.push('Receipt screenshot: on the staff screen (and in the receipts folder).');
  lines.push('', 'Items:');
  items.forEach(function (i) { lines.push('- ' + i.qty + ' × ' + i.name + (i.options ? ' (' + i.options + ')' : '') + (i.total !== null ? ' — ₱' + i.total : '')); });
  lines.push('', 'Total: ' + (o.total !== '' ? '₱' + o.total : 'not provided'));
  MailApp.sendEmail(CONFIG.notifyEmail, oneLine(subject), lines.join('\n'));
}

const CUSTOMER_MESSAGES = {
  confirmed: function (o) {
    return o.mode === 'delivery'
      ? ['Your order ' + o.orderNo + ' is confirmed', 'We’re making your order now. Our runner will bring it to ' + o.department + ', ' + o.roomStation + ' (' + o.slotLabel + ').']
      : ['Your order ' + o.orderNo + ' is confirmed', 'We’re making your order. Pick it up at the 2nd floor kiosk, Madonna Hospital' + (o.slotLabel ? ' (' + o.slotLabel + ')' : '') + '. Show order no. ' + o.orderNo + '.'];
  },
  out_for_delivery: function (o) { return ['Your order ' + o.orderNo + ' is on its way', 'Our runner is bringing your order to ' + o.department + ', ' + o.roomStation + ' now. Please keep your phone close; we’ll call if we can’t find you.']; },
  delivered: function (o) { return ['Your order ' + o.orderNo + ' was delivered', 'Your order was handed over. Enjoy, and thank you for ordering from The Callroom!']; },
  ready: function (o) { return ['Your order ' + o.orderNo + ' is ready', 'Your order is ready at the 2nd floor kiosk, Madonna Hospital. Show order no. ' + o.orderNo + '.']; },
};

function notifyCustomer_(o, event) {
  const msg = CUSTOMER_MESSAGES[event] && CUSTOMER_MESSAGES[event](o);
  if (!msg) return;
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(o.email || '')) {
    try {
      MailApp.sendEmail(o.email, oneLine(msg[0] + ' — The Callroom'),
        'Hi ' + o.name + ',\n\n' + msg[1] + '\n\nQuestions? Call the kiosk: 0932 723 3849.\n\nThe Callroom by Dr. Coffee', { name: 'The Callroom by Dr. Coffee' });
    } catch (err) {
      console.error('Customer email failed: ' + err);
    }
  }
  notifyCustomerSms_(o, event, msg);
}

// SMS hook: connect an SMS provider here later (e.g. Semaphore). Only sends when the
// customer ticked "Text me…" (o.notifyBySms === 'yes'). Does nothing for now.
function notifyCustomerSms_(o, event, msg) {
  if (o.notifyBySms !== 'yes') return;
  // e.g. UrlFetchApp.fetch('https://api.semaphore.co/api/v4/messages', { method: 'post', payload: { apikey: …, number: o.phone, message: msg[1] } });
}

// Trims, removes control characters (newlines included) and caps length.
function sanitize(value, maxLength) {
  if (value === undefined || value === null) return '';
  return String(value).replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function oneLine(value) {
  return sanitize(value, 200);
}

// Returns a non-negative amount rounded to 2 decimals, or null if not a number.
function toAmount(value) {
  const n = Number(value);
  if (!isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

/* ================= Time slot helpers ================= */

// Builds the list of bookable time slots for a day from
// CONFIG.bookingHours. Pure function of CONFIG — no calendar lookups —
// since slots are the same every open day and are never filtered by
// what's already booked.
function buildTimeSlots() {
  const hours = CONFIG.bookingHours;
  const step = hours.slotMinutes;
  const startMinutes = timeStrToMinutes(hours.start);
  const endMinutes = timeStrToMinutes(hours.end);

  const slots = [];
  for (let m = startMinutes; m + step <= endMinutes; m += step) {
    const slotStart = minutesToTimeStr(m);
    const slotEnd = minutesToTimeStr(m + step);
    slots.push({
      id: slotStart,                       // e.g. '07:00' — stable, sortable, used by the widget
      label: formatTime12h(slotStart),     // e.g. '7:00 AM' — shown to the customer (just the start time, not the full range)
      // 'AM' or 'PM', based on the slot's START time. Lets the widget
      // ask "AM or PM?" first and only show matching slots, instead of
      // listing all ~27 at once. A slot straddling noon (11:30 AM–12:00
      // PM) is grouped under AM since that's when it starts.
      period: formatTime12hParts(slotStart).period,
      startTime: slotStart,
      endTime: slotEnd,
    });
  }
  return slots;
}

function timeStrToMinutes(timeStr) {
  const parts = timeStr.split(':').map(Number);
  return parts[0] * 60 + parts[1];
}

function minutesToTimeStr(totalMinutes) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
}

// Returns { hour12, minuteStr, period } for a 24-hour "HH:MM" string.
function formatTime12hParts(timeStr) {
  const parts = timeStr.split(':').map(Number);
  const hour = parts[0];
  const minute = parts[1];
  const period = hour >= 12 ? 'PM' : 'AM';
  let hour12 = hour % 12;
  if (hour12 === 0) hour12 = 12;
  const minuteStr = (minute < 10 ? '0' : '') + minute;
  return { hour12: hour12, minuteStr: minuteStr, period: period };
}

function formatTime12h(timeStr) {
  const p = formatTime12hParts(timeStr);
  return p.hour12 + ':' + p.minuteStr + ' ' + p.period;
}

/* ================= Date helpers ================= */

function parseDateOnly(dateStr) {
  const parts = dateStr.split('-').map(Number);
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function combineDateAndTime(dateObj, timeStr) {
  const parts = timeStr.split(':').map(Number);
  const result = new Date(dateObj);
  result.setHours(parts[0], parts[1], 0, 0);
  return result;
}

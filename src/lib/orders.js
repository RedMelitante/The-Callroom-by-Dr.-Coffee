// Orders, in-hospital delivery and staff calls to the Apps Script (integrations/google-apps-script/Code.gs).
import { FORMS_ENDPOINT, QR_ACCOUNT_NAME } from './site.js';
import { postToEndpoint } from './submit.js';
import { manilaNow } from './hours.js';

export const HAS_BACKEND = !!FORMS_ENDPOINT;

async function getFromEndpoint(params) {
  const url = FORMS_ENDPOINT + (FORMS_ENDPOINT.includes('?') ? '&' : '?') + new URLSearchParams(params).toString();
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  const reply = await res.json();
  if (reply && reply.error) throw new Error(reply.message || reply.error);
  return reply;
}

const DAY_NAMES = { Mon: 'Mon', Tue: 'Tue', Wed: 'Wed', Thu: 'Thu', Fri: 'Fri', Sat: 'Sat', Sun: 'Sun' };
const to12 = (hm) => { const [h, m] = String(hm).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

/** Human text for the delivery hours, e.g. "7:00 AM – 4:00 PM, Mon–Sat". */
export function deliveryHoursText(d) {
  const days = (d?.days || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']).map((x) => DAY_NAMES[x] || x);
  const range = days.length === 6 && days[0] === 'Mon' && days[5] === 'Sat' ? 'Mon–Sat' : days.join(', ');
  return `${to12(d?.start || '07:00')} – ${to12(d?.end || '16:00')}, ${range}`;
}

/**
 * Delivery settings for checkout. Without the backend (or if it can't be reached) delivery is hidden,
 * because the shop can't receive delivery orders then.
 */
export async function getCheckoutSettings() {
  if (!HAS_BACKEND) return { delivery: null, qrAccountName: QR_ACCOUNT_NAME };
  try {
    const s = await getFromEndpoint({ action: 'settings' });
    return { delivery: s.delivery, qrAccountName: s.qrAccountName || QR_ACCOUNT_NAME };
  } catch {
    return { delivery: null, qrAccountName: QR_ACCOUNT_NAME };
  }
}

/** Delivery time choices: ASAP (if not full) plus the open 15-minute slots for today. */
export function deliveryTimeChoices(d) {
  if (!d || !d.open) return [];
  const today = manilaNow().date;
  const iso = (hm) => `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}T${hm}:00+08:00`;
  const out = [];
  if (d.asapAvailable) out.push({ value: 'asap', label: `ASAP · ~${d.asapMinutes || 20} min` });
  (d.slots || []).forEach((hm) => out.push({ value: iso(hm), label: to12(hm) }));
  return out;
}

/** Reserves the order number shown in the QR payment steps. */
export async function reserveOrderNo() {
  if (HAS_BACKEND) {
    try {
      const r = await postToEndpoint({ action: 'reserve' });
      if (r.orderNo) return r.orderNo;
    } catch {
      /* fall through */
    }
  }
  return 'CR-' + String(Date.now() % 100000).padStart(5, '0');
}

/** Order status for the confirmation pages (needs the private track code). */
export const getOrderStatus = (no, token) => getFromEndpoint({ action: 'status', no, token });

/** Staff-screen calls; need the staff key. */
export const staffCall = (staffKey, op, data = {}) => postToEndpoint({ action: 'staff', staffKey, op, ...data });

/** Shrinks a receipt screenshot on the phone before upload (max 1400px, JPEG). */
export function imageToDataUrl(file, max = 1400, quality = 0.75) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) return reject(new Error('Please choose an image file.'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That image couldn't be read. Try a screenshot (PNG or JPG).")); };
    img.src = url;
  });
}

/** "Save QR to phone": the share sheet on phones (Save Image → Photos), otherwise a download. */
export async function saveQr(src, filename = 'callroom-qr-ph.png') {
  try {
    const blob = await (await fetch(src)).blob();
    const file = new File([blob], filename, { type: blob.type || 'image/png' });
    const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (mobile && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'The Callroom QR Ph' });
      return 'shared';
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    return 'downloaded';
  } catch (err) {
    if (err && err.name === 'AbortError') return 'cancelled';
    window.open(src, '_blank');
    return 'opened';
  }
}

/** Copies text; falls back for older browsers. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const okCopy = document.execCommand('copy');
    ta.remove();
    return okCopy;
  }
}

export const peso2 = (n) => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

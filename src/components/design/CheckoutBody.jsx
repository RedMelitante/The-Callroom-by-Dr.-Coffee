// Generated from the Claude Design component CheckoutBody.dc.html (pickup or in-hospital delivery,
// QR Ph with manual check); markup and styles kept verbatim, then wired to the cart and the Apps Script.
import { Fragment } from 'preact';
import { DCLogic } from '../../lib/dc.js';
import { connectCart, totals, clearCart } from '../../lib/cart.js';
import { peso } from '../../lib/catalog.js';
import { pickupSchedule } from '../../lib/hours.js';
import { sendRequest, remember } from '../../lib/submit.js';
import { CONTACT, QR_IMAGE, QR_ACCOUNT_NAME } from '../../lib/site.js';
import { HAS_BACKEND, getCheckoutSettings, deliveryTimeChoices, deliveryHoursText, reserveOrderNo, imageToDataUrl, saveQr, copyText, peso2 } from '../../lib/orders.js';

const FIELD = 'min-height: 50px; padding: 0 16px; border-radius: 12px; background: #FFFFFF; font-family: inherit; font-size: 16px; color: #2B1A12';
const fieldStyle = (bad) => `${FIELD}; border: ${bad ? '2px solid #B5432A' : '1.5px solid #D6C3A5'}`;
const selectStyle = (bad) => `min-height: 50px; padding: 0 14px; border-radius: 12px; border: ${bad ? '2px solid #B5432A' : '1.5px solid #D6C3A5'}; background: #FFFFFF; font-family: inherit; font-size: 16px; color: #2B1A12`;
const ERR = 'font-size: 13px; color: #9A3520; font-weight: 600';

class Logic extends DCLogic {
constructor(p) {
super(p);
this.state = { step: 1, mode: 'pickup', slot: '', dslot: '', pay: 'qrph', name: '', phone: '', email: '', notify: true,
recipient: '', dept: '', floor: '', room: '', notes: '', ref: '', proof: '', proofName: '', proofError: '', orderNo: '',
settings: null, copied: false, qrMsg: '', errors: {}, sending: false, failed: '' };
connectCart(this);
}
componentDidMount() {
try { const c = JSON.parse(localStorage.getItem('callroom:contact') || '{}'); this.setState({ name: c.name || '', phone: c.phone || '', email: c.email || '' }); } catch { /* ignore */ }
this.loadSettings();
}
async loadSettings() {
const settings = await getCheckoutSettings();
const patch = { settings };
if (this.state.mode === 'delivery' && !(settings.delivery && settings.delivery.open)) { patch.mode = 'pickup'; patch.pay = 'qrph'; }
this.setState(patch);
}
validate(step) {
const s = this.state;
const e = {};
if (step === 1) {
if (!s.name.trim()) e.name = 'Enter the name we should call.';
if (s.phone.replace(/\D/g, '').length !== 11) e.phone = 'Enter an 11-digit mobile number. We call this number about your order.';
if (s.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.email)) e.email = 'Enter a valid email, or leave it blank.';
}
if (step === 2 && s.mode === 'delivery') {
if (!s.recipient.trim() && !s.name.trim()) e.recipient = 'Who should we hand it to?';
if (!s.dept) e.dept = 'Choose the department.';
if (!s.floor) e.floor = 'Choose the floor.';
if (!s.room.trim()) e.room = 'Enter the room or station.';
const choices = deliveryTimeChoices(s.settings && s.settings.delivery);
if (!choices.length) e.dslot = 'No delivery times are left today. Please choose pickup.';
}
if (step === 3 && s.pay === 'qrph' && s.ref.replace(/\D/g, '').length < 6) e.ref = 'Enter the Ref No. from your payment receipt.';
this.setState({ errors: e });
return !Object.keys(e).length;
}
async goNext() {
const s = this.state;
if (!this.validate(s.step)) return;
if (s.step === 1) this.loadSettings(); // pause / hours apply straight away
if (s.step === 2 && !s.orderNo) {
this.setState({ step: 3 });
const orderNo = await reserveOrderNo();
this.setState({ orderNo });
return;
}
this.setState({ step: Math.min(4, s.step + 1) });
}
async onProof(ev) {
const file = ev.currentTarget.files && ev.currentTarget.files[0];
if (!file) { this.setState({ proof: '', proofName: '', proofError: '' }); return; }
try {
const proof = await imageToDataUrl(file);
this.setState({ proof, proofName: file.name, proofError: '' });
} catch (err) {
this.setState({ proof: '', proofName: '', proofError: err.message });
}
}
async place(e, ctx) {
e.preventDefault();
const s = this.state;
if (s.sending || !ctx.cart.count) return;
const delivery = s.mode === 'delivery';
const choice = delivery ? (ctx.dchoices.find((c) => c.value === s.dslot) || ctx.dchoices[0]) : null;
if (delivery && !choice) { this.setState({ step: 2, failed: 'No delivery times are left today. Please choose pickup.' }); return; }
const pickupSlot = s.slot || ctx.schedule.slots[0];
const order = {
no: s.orderNo, mode: s.mode, name: s.name.trim(), phone: s.phone.trim(), email: s.email.trim(), notify: s.notify,
fulfillment: delivery ? 'Deliver inside Madonna Hospital' : 'Pickup at the 2nd floor kiosk, Madonna Hospital',
when: delivery ? 'Today' : ctx.schedule.when, slot: delivery ? choice.label : pickupSlot,
pay: s.pay === 'qrph' ? 'QR Ph' : 'Cash on delivery',
delivery: delivery ? { recipient_name: (s.recipient || s.name).trim(), mobile: s.phone.trim(), department: s.dept, floor: s.floor, room_station: s.room.trim(), notes: s.notes.trim(), slot: choice.value } : null,
payment: { method: s.pay === 'qrph' ? 'qrph_manual' : 'cash_on_delivery', ref: s.pay === 'qrph' ? s.ref.trim() : '', proof: s.pay === 'qrph' && s.proof ? s.proof : null },
items: ctx.cart.items.map((i) => ({ name: i.name, size: i.size, opts: i.opts, qty: i.qty, total: i.total })), total: ctx.cart.sum,
};
const lines = [`New ${delivery ? 'DELIVERY' : 'pickup'} order ${s.orderNo}`, '', `Name: ${order.name}`, `Mobile: ${order.phone}`, order.email ? `Email: ${order.email}` : null,
delivery ? `Deliver to: ${order.delivery.recipient_name} · ${s.dept} · ${s.floor} · ${order.delivery.room_station} · ${choice.label}` : `Pickup: ${order.when}, ${pickupSlot}`,
delivery && order.delivery.notes ? `Notes for the runner: ${order.delivery.notes}` : null,
s.pay === 'qrph' ? `Payment: QR Ph · Ref ${order.payment.ref} · ${peso2(ctx.cart.sum)} (check the account)` : `Payment: Cash on delivery · collect ${peso(ctx.cart.sum)}`,
`Text when ready: ${s.notify ? 'Yes' : 'No'}`, '',
...ctx.cart.items.map((i) => `${i.qty} × ${i.name} (${i.opts}) — ${peso(i.total)}`), '', `Total: ${peso(ctx.cart.sum)}`].filter((l) => l !== null);
this.setState({ sending: true, failed: '' });
try {
const { via, data } = await sendRequest('order', `${delivery ? 'Delivery' : 'Pickup'} order ${s.orderNo} · ${order.when}, ${order.slot}`, lines, { action: 'order', order });
const record = { ...order, no: (data && data.orderNo) || s.orderNo, delivery: order.delivery, payment: { method: order.payment.method, ref: order.payment.ref }, via,
trackToken: (data && data.trackToken) || '', status: (data && data.status) || '', paymentStatus: (data && data.paymentStatus) || '', placedAt: new Date().toISOString() };
try { sessionStorage.setItem('callroom:last-order', JSON.stringify(record)); localStorage.setItem('callroom:contact', JSON.stringify({ name: order.name, phone: order.phone, email: order.email })); } catch { /* ignore */ }
remember('orders', record);
clearCart();
setTimeout(() => { location.href = delivery ? '/order/delivery' : '/order/confirmed'; }, via === 'email' ? 600 : 0);
} catch (err) {
const slotGone = /filled up|isn.t available/i.test(err.message || '');
if (slotGone) { this.loadSettings(); this.setState({ step: 2 }); }
this.setState({ sending: false, failed: `${err.message && !/^Request failed/.test(err.message) ? err.message : "We couldn't send your order."} ${slotGone ? '' : `Please try again, or call us at ${CONTACT.phone}.`}`.trim() });
}
}
renderVals() {
const s = this.state;
const cart = totals(s.mounted ? undefined : []);
const schedule = pickupSchedule();
const d = s.settings && s.settings.delivery;
const deliveryOpen = !!(d && d.open);
const del = s.mode === 'delivery' && deliveryOpen;
const dchoices = deliveryTimeChoices(d);
const dslot = dchoices.find((c) => c.value === s.dslot) ? s.dslot : (dchoices[0] && dchoices[0].value);
const pslot = s.slot || schedule.slots[0];
const labels = ['Details', del ? 'Delivery' : 'Pickup', 'Payment', 'Review'];
const err = s.errors;
const field = (k) => (ev) => this.setState({ [k]: ev.currentTarget.value, errors: { ...s.errors, [k]: undefined } });
const modes = [
{ id: 'pickup', label: 'Pickup at The Callroom', note: '2nd floor kiosk, Madonna Hospital. Ready in about 10–15 minutes.', price: 'Free' },
...(deliveryOpen ? [{ id: 'delivery', label: 'Deliver inside Madonna Hospital', note: `To your department, nurse station or clinic. About 15–25 minutes.`, price: 'Free · no minimum order' }] : [])
];
let pays = [{ id: 'qrph', label: 'QR Ph', note: 'GCash, Maya or any bank app' }];
if (del) pays = pays.concat([{ id: 'cash', label: 'Cash on delivery', note: 'Pay the runner when it arrives' }]);
const pay = pays.find((p) => p.id === s.pay) ? s.pay : 'qrph';
const isQr = pay === 'qrph';
const amount2 = peso2(cart.sum);
const choice = dchoices.find((c) => c.value === dslot);
const departments = (d && d.departments) || [];
const floors = (d && d.floors) || [];
const deliveryNote = d && d.paused ? 'In-hospital delivery is paused right now. You can still order for pickup.' : `Delivery is available ${deliveryHoursText(d || {})}.`;
return {
steps: labels.map((l, i) => ({ n: i + 1, label: l, bar: i + 1 <= s.step ? '#2F6F6A' : '#E3D5BF', fg: i + 1 === s.step ? '#2B1A12' : '#5A3A28' })),
s1: s.step === 1, s2: s.step === 2, s3: s.step === 3, s4: s.step === 4,
modes: modes.map((m) => { const sel = m.id === (del ? 'delivery' : 'pickup'); return { ...m, isPickup: m.id === 'pickup', isDelivery: m.id === 'delivery', sel: sel ? 'true' : 'false', bg: sel ? '#F1E3CC' : '#FFFFFF', bd: sel ? '#2B1A12' : '#D6C3A5', iconBg: sel ? '#2B1A12' : '#EFE4D2', iconFg: sel ? '#F7F0E4' : '#2B1A12', pick: () => this.setState({ mode: m.id, pay: m.id === 'pickup' ? 'qrph' : s.pay, errors: {} }) }; }),
isDelivery: del, deliveryClosed: s.settings !== null && !deliveryOpen, deliveryNote, settingsLoading: s.settings === null && HAS_BACKEND,
timeTitle: del ? 'Delivery time' : 'Pickup time',
timeNote: del ? `Today. Delivery runs ${deliveryHoursText(d)}.` : `${schedule.when}. Slots every 15 minutes from 7:00 AM to 4:45 PM, Mon–Sat.`,
slots: del
? dchoices.map((c) => { const sel = c.value === dslot; return { label: c.label, sel: sel ? 'true' : 'false', bg: sel ? '#2B1A12' : '#FFFFFF', fg: sel ? '#F7F0E4' : '#2B1A12', bd: sel ? '#2B1A12' : '#D6C3A5', pick: () => this.setState({ dslot: c.value }) }; })
: schedule.slots.map((t) => { const sel = t === pslot; return { label: t, sel: sel ? 'true' : 'false', bg: sel ? '#2B1A12' : '#FFFFFF', fg: sel ? '#F7F0E4' : '#2B1A12', bd: sel ? '#2B1A12' : '#D6C3A5', pick: () => this.setState({ slot: t }) }; }),
payNote: del ? 'Pay now with QR Ph, or pay the runner in cash when it arrives.' : 'Pay now with QR Ph so your drink is ready when you arrive.',
pays: pays.map((p) => { const sel = p.id === pay; return { ...p, sel: sel ? 'true' : 'false', bg: sel ? '#F1E3CC' : '#FFFFFF', bd: sel ? '#2B1A12' : '#D6C3A5', pick: () => this.setState({ pay: p.id, errors: {} }) }; }),
isQr, isCash: !isQr,
qrImage: QR_IMAGE, qrAccountName: (s.settings && s.settings.qrAccountName) || QR_ACCOUNT_NAME, qrMsg: s.qrMsg,
saveQrClick: async () => { const r = await saveQr(QR_IMAGE); this.setState({ qrMsg: r === 'downloaded' ? 'QR saved to your downloads.' : r === 'shared' ? 'Choose "Save Image" to keep it in your photos.' : '' }); },
amount2, orderNo: s.orderNo || 'your order number',
copy: async () => { if (await copyText(cart.sum.toFixed(2))) { this.setState({ copied: true }); setTimeout(() => this.setState({ copied: false }), 2000); } },
copyLabel: s.copied ? 'Copied ✓' : 'Copy amount',
showProof: HAS_BACKEND, proofName: s.proofName, proofError: s.proofError, onProof: (ev) => this.onProof(ev),
name: s.name, phone: s.phone, email: s.email, notify: s.notify, ref: s.ref,
onName: field('name'), onPhone: field('phone'), onEmail: field('email'), onRef: field('ref'), onNotify: (ev) => this.setState({ notify: ev.currentTarget.checked }),
recipient: s.recipient || s.name, onRecipient: field('recipient'), dept: s.dept, onDept: field('dept'), floor: s.floor, onFloor: field('floor'), room: s.room, onRoom: field('room'), notes: s.notes, onNotes: field('notes'),
departments, floors,
errName: err.name, errPhone: err.phone, errEmail: err.email, errRecipient: err.recipient, errDept: err.dept, errFloor: err.floor, errRoom: err.room, errDslot: err.dslot, errRef: err.ref,
st: { name: fieldStyle(err.name), phone: fieldStyle(err.phone), email: fieldStyle(err.email), recipient: fieldStyle(err.recipient), dept: selectStyle(err.dept), floor: selectStyle(err.floor), room: fieldStyle(err.room), notes: fieldStyle(false), ref: fieldStyle(err.ref) },
whoLabel: del ? 'Deliver to' : 'Pickup by', whoName: del ? (s.recipient || s.name) : s.name, whoPhone: s.phone,
whereLabel: del ? 'Where and when' : 'When', whereMain: del ? `${s.dept} · ${s.floor}` : `${schedule.when}, ${pslot}`, whereSub: del ? `${s.room} · ${choice ? choice.label : ''}` : '2nd floor kiosk',
payLabel: isQr ? `QR Ph · Ref ${s.ref}` : 'Cash on delivery', paySub: isQr ? amount2 : `Pay the runner ${cart.subtotal}`,
reviewNote: del ? 'By placing this order you agree to receive it inside Madonna Hospital. We hand it to you, your department’s reception or the nurse station, and call you if we can’t find you.' : 'By placing this order you agree to pick it up at the 2nd floor kiosk, Madonna Hospital.',
items: cart.items, count: cart.count, countLabel: `${cart.count} item${cart.count === 1 ? '' : 's'}`, total: cart.subtotal,
modeLine: del ? 'Delivery inside the hospital' : 'Pickup at the 2nd floor kiosk',
emptyCart: !!s.mounted && cart.count === 0, sending: s.sending, failed: s.failed,
canBack: s.step > 1, notBack: s.step === 1, notLast: s.step < 4, isLast: s.step === 4,
nextLabel: s.step === 3 ? 'Review order' : 'Continue',
next: () => this.goNext(),
back: () => this.setState({ step: Math.max(1, s.step - 1), errors: {} }),
placeOrder: (e) => this.place(e, { cart, schedule, dchoices }),
placeLabel: s.sending ? 'Sending…' : `Place order · ${cart.subtotal}`
};
}
}

export default class CheckoutBody extends Logic {
  render() {
    const { amount2, back, canBack, copy, copyLabel, count, countLabel, deliveryClosed, deliveryNote, departments, dept, email, emptyCart, errDept, errDslot, errEmail, errFloor, errName, errPhone, errRecipient, errRef, errRoom, failed, floor, floors, isCash, isDelivery, isLast, isQr, items, modeLine, modes, name, next, nextLabel, notBack, notLast, notes, notify, onDept, onEmail, onFloor, onName, onNotes, onNotify, onPhone, onProof, onRecipient, onRef, onRoom, orderNo, payLabel, payNote, paySub, pays, phone, placeLabel, placeOrder, proofError, proofName, qrAccountName, qrImage, qrMsg, recipient, ref, reviewNote, room, s1, s2, s3, s4, saveQrClick, sending, settingsLoading, showProof, slots, st, steps, timeNote, timeTitle, total, whereLabel, whereMain, whereSub, whoLabel, whoName, whoPhone } = this.renderVals();
    return (
      <Fragment>
<div style="width: 100%; font-family: 'DM Sans', system-ui, sans-serif; color: #2B1A12; background: #F7F0E4; padding: clamp(24px, 4vw, 56px) clamp(20px, 4vw, 40px) clamp(56px, 7vw, 96px); box-sizing: border-box">
<div style="max-width: 1240px; margin: 0 auto; display: flex; flex-direction: column; gap: 28px">

<div style="display: flex; flex-direction: column; gap: 8px">
<span style="font-family: 'IBM Plex Mono', monospace; font-size: 12px; letter-spacing: 0.14em; text-transform: uppercase; color: #2F6F6A; font-weight: 600">Pickup or free delivery inside Madonna Hospital</span>
<h1 style="margin: 0; font-family: 'Bricolage Grotesque', sans-serif; font-weight: 800; font-size: clamp(34px, 4.6vw, 56px); letter-spacing: -0.03em; line-height: 1">Checkout</h1>
</div>

<ol aria-label="Checkout steps" style="list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px">
{(steps).map((s, _i0) => (<Fragment key={_i0}>
<li style="display: flex; flex-direction: column; gap: 8px">
<span style={`height: 6px; border-radius: 999px; background: ${s.bar}`}></span>
<span style={`display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 700; color: ${s.fg}`}><span style="font-family: 'IBM Plex Mono', monospace; font-size: 12px">0{s.n}</span><span>{s.label}</span></span>
</li>
</Fragment>))}
</ol>

<div style="display: flex; flex-wrap: wrap; gap: 24px; align-items: flex-start">
<div style="flex: 999 1 560px; min-width: 0; background: #FFFBF4; border: 1px solid #E3D5BF; border-radius: 24px; padding: clamp(20px, 3vw, 36px); display: flex; flex-direction: column; gap: 24px">

{(s1) ? (<Fragment>
<div style="display: flex; flex-direction: column; gap: 20px">
<div style="display: flex; flex-direction: column; gap: 4px"><h2 style="margin: 0; font-family: 'Bricolage Grotesque', sans-serif; font-weight: 700; font-size: 26px">Your details</h2><p style="margin: 0; color: #5A3A28; font-size: 15px">We'll use these to call your name or reach you about your order.</p></div>
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px">
<div style="display: flex; flex-direction: column; gap: 8px"><label for="co-name" style="font-weight: 700; font-size: 14px">Full name</label><input id="co-name" type="text" autocomplete="name" required value={name} onInput={onName} aria-invalid={errName ? 'true' : undefined} aria-describedby={errName ? 'co-name-err' : undefined} style={st.name} />{errName ? <span id="co-name-err" style={ERR}>{errName}</span> : null}</div>
<div style="display: flex; flex-direction: column; gap: 8px"><label for="co-phone" style="font-weight: 700; font-size: 14px">Mobile number</label><input id="co-phone" type="tel" autocomplete="tel" inputmode="tel" required placeholder="0917 555 0123" value={phone} onInput={onPhone} aria-invalid={errPhone ? 'true' : undefined} aria-describedby={errPhone ? 'co-phone-err' : undefined} style={st.phone} />{errPhone ? <span id="co-phone-err" style={ERR}>{errPhone}</span> : null}</div>
<div style="display: flex; flex-direction: column; gap: 8px; grid-column: 1 / -1"><label for="co-email" style="font-weight: 700; font-size: 14px">Email <span style="font-weight: 500; color: #5A3A28">(optional, for your receipt and order updates)</span></label><input id="co-email" type="email" autocomplete="email" placeholder="you@example.com" value={email} onInput={onEmail} aria-invalid={errEmail ? 'true' : undefined} aria-describedby={errEmail ? 'co-email-err' : undefined} style={st.email} />{errEmail ? <span id="co-email-err" style={ERR}>{errEmail}</span> : null}</div>
</div>
<label style="display: flex; align-items: center; gap: 12px; font-size: 15px; min-height: 44px"><input type="checkbox" checked={notify} onChange={onNotify} style="width: 22px; height: 22px; accent-color: #2F6F6A" />Text me when my order is ready or on its way</label>
</div>
</Fragment>) : null}

{(s2) ? (<Fragment>
<div style="display: flex; flex-direction: column; gap: 22px">
<div style="display: flex; flex-direction: column; gap: 4px"><h2 style="margin: 0; font-family: 'Bricolage Grotesque', sans-serif; font-weight: 700; font-size: 26px">How do you want it?</h2><p style="margin: 0; color: #5A3A28; font-size: 15px">Delivery is free inside Madonna Hospital, with no minimum order.</p></div>

<fieldset style="border: none; margin: 0; padding: 0">
<legend style="position: absolute; width: 1px; height: 1px; overflow: hidden">Pickup or delivery</legend>
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px">
{(modes).map((m, _i0) => (<Fragment key={_i0}>
<button type="button" aria-pressed={m.sel} onClick={m.pick} style={`min-height: 96px; padding: 16px 18px; border-radius: 18px; border: 2px solid ${m.bd}; background: ${m.bg}; color: #2B1A12; font-family: inherit; text-align: left; display: flex; gap: 14px; align-items: flex-start; cursor: pointer`}>
<span style={`width: 44px; height: 44px; flex: none; border-radius: 12px; background: ${m.iconBg}; color: ${m.iconFg}; display: flex; align-items: center; justify-content: center`}>
{(m.isPickup) ? (<Fragment><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h13v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6z" /><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17" /><path d="M8 2v3M12 2v3" /></svg></Fragment>) : null}
{(m.isDelivery) ? (<Fragment><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 21V5a1 1 0 0 1 1-1h9v17" /><path d="M14 8h5a1 1 0 0 1 1 1v12" /><path d="M8 8h2M8 12h2M8 16h2M3 21h18" /></svg></Fragment>) : null}
</span>
<span style="display: flex; flex-direction: column; gap: 4px"><span style="font-weight: 800; font-size: 17px">{m.label}</span><span style="font-size: 14px; color: #5A3A28; line-height: 1.45">{m.note}</span><span style="font-family: 'IBM Plex Mono', monospace; font-size: 13px; font-weight: 600; color: #1F4F4B">{m.price}</span></span>
</button>
</Fragment>))}
</div>
</fieldset>
{(deliveryClosed) ? (<p role="status" style="margin: 0; padding: 12px 16px; border-radius: 14px; background: #EFE4D2; color: #5A3A28; font-size: 14px">{deliveryNote}</p>) : null}
{(settingsLoading) ? (<p style="margin: 0; font-size: 14px; color: #5A3A28">Checking whether in-hospital delivery is available…</p>) : null}

{(isDelivery) ? (<Fragment>
<div style="display: flex; flex-direction: column; gap: 16px; padding: 20px; border-radius: 18px; background: #F7F0E4; border: 1px dashed #B79C7A">
<span style="font-family: 'IBM Plex Mono', monospace; font-size: 12px; letter-spacing: 0.12em; text-transform: uppercase; color: #2F6F6A; font-weight: 600">Deliver to</span>
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px">
<div style="display: flex; flex-direction: column; gap: 8px"><label for="dl-name" style="font-weight: 700; font-size: 14px">Recipient name</label><input id="dl-name" type="text" required value={recipient} onInput={onRecipient} aria-invalid={errRecipient ? 'true' : undefined} aria-describedby={errRecipient ? 'dl-name-err' : undefined} style={st.recipient} />{errRecipient ? <span id="dl-name-err" style={ERR}>{errRecipient}</span> : null}</div>
<div style="display: flex; flex-direction: column; gap: 8px"><label for="dl-dept" style="font-weight: 700; font-size: 14px">Department</label><select id="dl-dept" required value={dept} onChange={onDept} aria-invalid={errDept ? 'true' : undefined} aria-describedby={errDept ? 'dl-dept-err' : undefined} style={st.dept}><option value="">Choose…</option>{departments.map((x) => <option key={x} value={x}>{x}</option>)}</select>{errDept ? <span id="dl-dept-err" style={ERR}>{errDept}</span> : null}</div>
<div style="display: flex; flex-direction: column; gap: 8px"><label for="dl-floor" style="font-weight: 700; font-size: 14px">Floor</label><select id="dl-floor" required value={floor} onChange={onFloor} aria-invalid={errFloor ? 'true' : undefined} aria-describedby={errFloor ? 'dl-floor-err' : undefined} style={st.floor}><option value="">Choose…</option>{floors.map((x) => <option key={x} value={x}>{x}</option>)}</select>{errFloor ? <span id="dl-floor-err" style={ERR}>{errFloor}</span> : null}</div>
<div style="display: flex; flex-direction: column; gap: 8px"><label for="dl-room" style="font-weight: 700; font-size: 14px">Room or station</label><input id="dl-room" type="text" required placeholder="e.g. Nurse station, Room 305" value={room} onInput={onRoom} aria-invalid={errRoom ? 'true' : undefined} aria-describedby={errRoom ? 'dl-room-err' : undefined} style={st.room} />{errRoom ? <span id="dl-room-err" style={ERR}>{errRoom}</span> : null}</div>
<div style="display: flex; flex-direction: column; gap: 8px; grid-column: 1 / -1"><label for="dl-notes" style="font-weight: 700; font-size: 14px">Notes for the runner <span style="font-weight: 500; color: #5A3A28">(optional)</span></label><input id="dl-notes" type="text" maxlength="300" placeholder="e.g. leave with the charge nurse" value={notes} onInput={onNotes} style={st.notes} /></div>
</div>
<p style="margin: 0; font-size: 13px; color: #5A3A28; line-height: 1.5">We hand orders to you, your department's reception or the nurse station. We don't enter the ICU, OR, delivery room, isolation or ER treatment areas.</p>
</div>
</Fragment>) : null}

<div style="display: flex; flex-direction: column; gap: 12px">
<div style="display: flex; flex-direction: column; gap: 2px"><h3 style="margin: 0; font-family: 'Bricolage Grotesque', sans-serif; font-weight: 700; font-size: 20px">{timeTitle}</h3><p style="margin: 0; color: #5A3A28; font-size: 14px">{timeNote}</p></div>
<div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 10px">
{(slots).map((t, _i0) => (<Fragment key={_i0}>
<button type="button" aria-pressed={t.sel} onClick={t.pick} style={`min-height: 52px; border-radius: 14px; border: 1.5px solid ${t.bd}; background: ${t.bg}; color: ${t.fg}; font-family: 'IBM Plex Mono', monospace; font-weight: 600; font-size: 15px; cursor: pointer`}>{t.label}</button>
</Fragment>))}
</div>
{errDslot ? <span role="alert" style={ERR}>{errDslot}</span> : null}
</div>
</div>
</Fragment>) : null}

{(s3) ? (<Fragment>
<div style="display: flex; flex-direction: column; gap: 20px">
<div style="display: flex; flex-direction: column; gap: 4px"><h2 style="margin: 0; font-family: 'Bricolage Grotesque', sans-serif; font-weight: 700; font-size: 26px">Payment</h2><p style="margin: 0; color: #5A3A28; font-size: 15px">{payNote}</p></div>
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px">
{(pays).map((p, _i0) => (<Fragment key={_i0}>
<button type="button" aria-pressed={p.sel} onClick={p.pick} style={`min-height: 84px; padding: 14px 18px; border-radius: 16px; border: 2px solid ${p.bd}; background: ${p.bg}; color: #2B1A12; font-family: inherit; text-align: left; display: flex; flex-direction: column; justify-content: center; gap: 4px; cursor: pointer`}>
<span style="font-weight: 800; font-size: 17px">{p.label}</span><span style="font-size: 13px; color: #5A3A28">{p.note}</span>
</button>
</Fragment>))}
</div>
{(isQr) ? (<Fragment>
<div style="display: flex; flex-direction: column; gap: 18px">
<div style="display: flex; flex-wrap: wrap; gap: 24px; padding: 20px; border-radius: 18px; background: #F7F0E4; border: 1px solid #E3D5BF">
<div style="flex: 0 0 210px; display: flex; flex-direction: column; align-items: center; gap: 10px; margin: 0 auto">
<img src={qrImage} alt={`QR Ph code to pay The Callroom (account name ${qrAccountName})`} width="200" height="252" style="width: 200px; height: auto; box-sizing: border-box; border-radius: 16px; background: #FFFFFF; border: 1px solid #E3D5BF; display: block" />
<span style="font-size: 13px; color: #5A3A28; text-align: center">Account name: {qrAccountName}</span>
<button type="button" onClick={saveQrClick} style="min-height: 46px; padding: 0 18px; border-radius: 999px; border: none; background: #2B1A12; color: #F7F0E4; font-family: inherit; font-weight: 700; font-size: 15px; cursor: pointer; display: inline-flex; align-items: center; gap: 8px"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>Save QR to phone</button>
{qrMsg ? <span role="status" style="font-size: 12px; color: #1F4F4B; text-align: center">{qrMsg}</span> : null}
</div>
<div style="flex: 1 1 260px; display: flex; flex-direction: column; gap: 16px; min-width: 0">
<div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 16px; border-radius: 14px; background: #FFFFFF; border: 1px solid #E3D5BF">
<span style="display: flex; flex-direction: column; gap: 2px"><span style="font-size: 13px; color: #5A3A28">Amount to pay</span><strong style="font-family: 'IBM Plex Mono', monospace; font-size: 30px; font-weight: 600">{amount2}</strong></span>
<button type="button" onClick={copy} style="min-height: 44px; padding: 0 16px; border-radius: 999px; border: 1.5px solid #2B1A12; background: transparent; color: #2B1A12; font-family: inherit; font-weight: 700; font-size: 14px; cursor: pointer">{copyLabel}</button>
</div>
<ol style="margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 12px; font-size: 15px; line-height: 1.5">
<li style="display: flex; gap: 12px"><span style="width: 28px; height: 28px; flex: none; border-radius: 999px; background: #2F6F6A; color: #FFFFFF; font-family: 'IBM Plex Mono', monospace; font-weight: 600; font-size: 13px; display: flex; align-items: center; justify-content: center">1</span><span>Tap <strong>Save QR to phone</strong>. On a computer, scan the code with your phone instead.</span></li>
<li style="display: flex; gap: 12px"><span style="width: 28px; height: 28px; flex: none; border-radius: 999px; background: #2F6F6A; color: #FFFFFF; font-family: 'IBM Plex Mono', monospace; font-weight: 600; font-size: 13px; display: flex; align-items: center; justify-content: center">2</span><span>Open GCash, Maya or your bank app, choose <strong>Scan QR</strong> or <strong>Pay QR</strong>, and upload the saved QR.</span></li>
<li style="display: flex; gap: 12px"><span style="width: 28px; height: 28px; flex: none; border-radius: 999px; background: #2F6F6A; color: #FFFFFF; font-family: 'IBM Plex Mono', monospace; font-weight: 600; font-size: 13px; display: flex; align-items: center; justify-content: center">3</span><span>Enter exactly <strong>{amount2}</strong>. If your app has a message box, type <strong>{orderNo}</strong>. Then pay and come back here.</span></li>
</ol>
</div>
</div>
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px">
<div style="display: flex; flex-direction: column; gap: 8px"><label for="co-ref" style="font-weight: 700; font-size: 14px">Reference number</label><input id="co-ref" type="text" inputmode="numeric" autocomplete="off" required value={ref} onInput={onRef} aria-invalid={errRef ? 'true' : undefined} aria-describedby={errRef ? 'co-ref-err co-ref-hint' : 'co-ref-hint'} style={st.ref} /><span id="co-ref-hint" style="font-size: 13px; color: #5A3A28">The Ref No. on your payment receipt</span>{errRef ? <span id="co-ref-err" style={ERR}>{errRef}</span> : null}</div>
{showProof ? <div style="display: flex; flex-direction: column; gap: 8px"><label for="co-proof" style="font-weight: 700; font-size: 14px">Receipt screenshot <span style="font-weight: 500; color: #5A3A28">(optional, helps us confirm faster)</span></label><input id="co-proof" type="file" accept="image/*" onChange={onProof} style="min-height: 50px; padding: 12px 14px; box-sizing: border-box; border-radius: 12px; border: 1.5px dashed #B79C7A; background: #FFFFFF; font-family: inherit; font-size: 15px; color: #2B1A12" />{proofName ? <span style="font-size: 13px; color: #1F4F4B">Attached: {proofName}</span> : null}{proofError ? <span role="alert" style={ERR}>{proofError}</span> : null}</div> : null}
</div>
<p style="margin: 0; padding: 14px 16px; border-radius: 14px; background: #DCEBE8; color: #1F4F4B; font-size: 15px; line-height: 1.5">We check payments in about 1–2 minutes and start your order right after. If we can't find yours, we'll call you.</p>
</div>
</Fragment>) : null}
{(isCash) ? (<Fragment>
<p style="margin: 0; padding: 14px 16px; border-radius: 14px; border: 1.5px dashed #B79C7A; font-size: 15px; color: #5A3A28">Pay the runner {total} when your order arrives. Exact amount helps.</p>
</Fragment>) : null}
</div>
</Fragment>) : null}

{(s4) ? (<Fragment>
<div style="display: flex; flex-direction: column; gap: 18px">
<h2 style="margin: 0; font-family: 'Bricolage Grotesque', sans-serif; font-weight: 700; font-size: 26px">Review your order</h2>
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px">
<div style="padding: 16px; border-radius: 16px; background: #F7F0E4; display: flex; flex-direction: column; gap: 4px"><span style="font-family: 'IBM Plex Mono', monospace; font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; color: #5A3A28">{whoLabel}</span><strong style="font-size: 16px">{whoName}</strong><span style="font-size: 14px; color: #5A3A28">{whoPhone}</span></div>
<div style="padding: 16px; border-radius: 16px; background: #F7F0E4; display: flex; flex-direction: column; gap: 4px"><span style="font-family: 'IBM Plex Mono', monospace; font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; color: #5A3A28">{whereLabel}</span><strong style="font-size: 16px">{whereMain}</strong><span style="font-size: 14px; color: #5A3A28">{whereSub}</span></div>
<div style="padding: 16px; border-radius: 16px; background: #F7F0E4; display: flex; flex-direction: column; gap: 4px"><span style="font-family: 'IBM Plex Mono', monospace; font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; color: #5A3A28">Payment</span><strong style="font-size: 16px">{payLabel}</strong><span style="font-size: 14px; color: #5A3A28">{paySub}</span></div>
</div>
<p style="margin: 0; font-size: 14px; color: #5A3A28">{reviewNote}</p>
</div>
</Fragment>) : null}

{failed ? (<p role="alert" style="margin: 0; padding: 12px 16px; border-radius: 14px; background: #F3DCD3; color: #7A2E1C; font-size: 15px; font-weight: 600">{failed}</p>) : null}
<div style="display: flex; flex-wrap: wrap; gap: 12px; justify-content: space-between; align-items: center; padding-top: 20px; border-top: 1px solid #E3D5BF">
{(canBack) ? (<Fragment><button type="button" onClick={back} style="min-height: 52px; padding: 0 22px; border-radius: 999px; border: 1.5px solid #2B1A12; background: transparent; color: #2B1A12; font-family: inherit; font-weight: 700; font-size: 16px; cursor: pointer">Back</button></Fragment>) : null}
{(notBack) ? (<Fragment><a href="/cart" style="display: inline-flex; align-items: center; min-height: 52px; font-weight: 700; color: #8A4F17">Back to cart</a></Fragment>) : null}
{(notLast) ? (<Fragment><button type="button" onClick={next} style="min-height: 52px; padding: 0 28px; border-radius: 999px; border: none; background: #2B1A12; color: #F7F0E4; font-family: inherit; font-weight: 700; font-size: 16px; cursor: pointer">{nextLabel}</button></Fragment>) : null}
{(isLast) ? (<Fragment><button type="button" onClick={placeOrder} disabled={sending || !count} style={`min-height: 52px; padding: 0 28px; border-radius: 999px; border: none; background: ${count ? '#E0A458' : '#E3D5BF'}; color: ${count ? '#2B1A12' : '#7A624C'}; font-family: inherit; font-weight: 800; font-size: 16px; cursor: pointer`}>{placeLabel}</button></Fragment>) : null}
</div>
</div>

<aside aria-label="Order summary" style="flex: 1 1 320px; min-width: 0; background: #FFFBF4; border: 1px solid #E3D5BF; border-radius: 24px; overflow: hidden">
<div style="display: flex; justify-content: space-between; padding: 12px 22px; background: #2B1A12; color: #F7F0E4; font-family: 'IBM Plex Mono', monospace; font-size: 12px; letter-spacing: 0.1em; text-transform: uppercase"><span>Rx · Your order</span><span>{countLabel}</span></div>
<div style="padding: 8px 22px 22px; display: flex; flex-direction: column">
{items.map((i) => (<div key={i.id} style="display: flex; justify-content: space-between; gap: 12px; padding: 14px 0; border-bottom: 1px dashed #D6C3A5"><span style="display: flex; flex-direction: column; gap: 2px"><strong>{i.name}{i.qty > 1 ? ` ×${i.qty}` : ''}</strong><span style="font-size: 13px; color: #5A3A28">{i.opts}</span></span><span style="font-family: 'IBM Plex Mono', monospace">{i.line}</span></div>))}
{emptyCart ? (<p style="margin: 14px 0 0; font-size: 15px; color: #5A3A28">Your order is empty. <a href="/order" style="color: #8A4F17; font-weight: 700">Add a drink</a> first.</p>) : null}
<div style="display: flex; justify-content: space-between; gap: 12px; padding: 14px 0; border-bottom: 1px dashed #D6C3A5"><span>{modeLine}</span><span style="font-family: 'IBM Plex Mono', monospace; color: #1F4F4B; font-weight: 600">Free</span></div>
<div style="display: flex; justify-content: space-between; align-items: baseline; padding-top: 16px"><strong style="font-size: 18px">Total</strong><span style="font-family: 'IBM Plex Mono', monospace; font-weight: 600; font-size: 24px">{total}</span></div>
</div>
</aside>
</div>
</div>
</div>
      </Fragment>
    );
  }
}

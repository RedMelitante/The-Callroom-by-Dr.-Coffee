// Generated from the Claude Design component DeliveryConfirmationBody.dc.html; markup and styles kept
// verbatim, then wired to the placed order and its live status from the Apps Script.
import { Fragment } from 'preact';
import { DCLogic } from '../../lib/dc.js';
import { peso } from '../../lib/catalog.js';
import { CONTACT } from '../../lib/site.js';
import { getOrderStatus } from '../../lib/orders.js';

const POLL_MS = 30000;
const addMinutes = (iso, m) => new Date(new Date(iso).getTime() + m * 60000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
const timeOf = (iso) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });

class Logic extends DCLogic {
constructor(p) { super(p); this.state = { order: null, ready: false, live: null }; }
componentDidMount() {
let order = null;
try { order = JSON.parse(sessionStorage.getItem('callroom:last-order') || 'null'); } catch { /* ignore */ }
if (order && order.mode !== 'delivery') order = null;
this.setState({ order, ready: true });
if (order && order.trackToken) {
this.poll = () => getOrderStatus(order.no, order.trackToken).then((live) => this.setState({ live })).catch(() => {});
this.poll();
this.timer = setInterval(() => { if (!document.hidden) this.poll(); }, POLL_MS);
}
}
componentWillUnmount() { clearInterval(this.timer); }
renderVals() {
const o = this.state.order;
const live = this.state.live;
if (!o) return { has: false, none: this.state.ready && !o, track: [] };
const qr = o.payment && o.payment.method === 'qrph_manual';
const status = (live && live.status) || o.status || (qr ? 'checking' : 'new');
const times = (live && live.times) || {};
const flow = qr ? ['received', 'checking', 'preparing', 'out_for_delivery', 'delivered'] : ['received', 'preparing', 'out_for_delivery', 'delivered'];
const labels = { received: 'Received', checking: 'Payment check', preparing: 'Preparing', out_for_delivery: 'Out for delivery', delivered: 'Delivered' };
const stamp = { received: times.received || timeOf(o.placedAt), checking: times.payment, preparing: times.preparing, out_for_delivery: times.out, delivered: times.delivered };
const at = status === 'new' ? 0 : Math.max(0, flow.indexOf(status === 'checking' ? 'checking' : status));
const issue = status === 'issue';
const track = flow.map((k, i) => ({ label: labels[k], time: stamp[k] || (i === at && !issue ? (k === 'checking' ? 'In progress' : 'Now') : '—'),
bar: i <= at && !issue ? '#2F6F6A' : '#E3D5BF', fg: i <= at ? '#2B1A12' : '#5A3A28' }));
const paid = (live && live.paymentStatus) || o.paymentStatus;
const refTail = String((o.payment && o.payment.ref) || '').replace(/\D/g, '').slice(-5);
const slotIso = o.delivery && o.delivery.slot && o.delivery.slot !== 'asap' ? o.delivery.slot : '';
const first = String(o.name || '').split(' ')[0];
return {
has: true, none: false, track, cols: flow.length,
thanks: (o.via === 'email' ? `Thanks, ${first}. Your email app has opened with your order: press send so it reaches us. ` : `Thanks, ${first}. `) +
(qr ? 'As soon as we confirm your QR payment, we\'ll make your order and our runner will bring it to you, free, in about 15–25 minutes.' : 'Your order is being made and our runner will bring it to you, free, in about 15–25 minutes.'),
no: o.no, eta: status === 'delivered' ? `delivered at ${times.delivered || ''}`.trim() : `around ${slotIso ? timeOf(slotIso) : addMinutes(o.placedAt, 20)}`,
note: issue ? `There's a problem with your order. We'll call you at ${o.phone}, or call us at ${CONTACT.phone}.`
: status === 'checking' ? `We're matching your QR payment (Ref …${refTail}). This usually takes 1–2 minutes, and we start your order right after. We'll ${o.email ? 'email you' : 'call you if needed'} when it's out for delivery and when it's delivered.`
: status === 'delivered' ? 'Delivered. Enjoy, and thank you for ordering from The Callroom!'
: `We'll ${o.email ? 'email you' : 'call you if needed'} when it's out for delivery and when it's delivered.`,
noteBg: issue ? '#F3DCD3' : '#DCEBE8', noteFg: issue ? '#7A2E1C' : '#1F4F4B',
who: (o.delivery && o.delivery.recipient_name) || o.name, dept: o.delivery && o.delivery.department, floor: o.delivery && o.delivery.floor, room: o.delivery && o.delivery.room_station,
payTag: qr ? (paid === 'confirmed' ? 'Paid · QR Ph' : 'QR Ph · checking') : (paid === 'collected' ? 'Paid · cash' : `Cash on delivery · ${peso(o.total)}`),
items: (o.items || []).map((i) => ({ label: `${i.name} · ${i.size === 'Large' ? 'L' : 'R'}${i.qty > 1 ? ` ×${i.qty}` : ''}`, price: peso(i.total) })),
total: peso(o.total),
};
}
}

export default class DeliveryConfirmationBody extends Logic {
  render() {
    const { cols, dept, eta, floor, has, items, no, none, note, noteBg, noteFg, payTag, room, thanks, total, track, who } = this.renderVals();
    return (
      <Fragment>
<div style="width: 100%; font-family: 'DM Sans', system-ui, sans-serif; color: #2B1A12; background: #F7F0E4; padding: clamp(28px, 5vw, 64px) clamp(20px, 4vw, 40px) clamp(56px, 7vw, 96px); box-sizing: border-box">
<div style="max-width: 1040px; margin: 0 auto; display: flex; flex-direction: column; gap: 28px">

{none ? (<div style="display: flex; flex-direction: column; align-items: flex-start; gap: 14px">
<h1 style="margin: 0; font-family: 'Bricolage Grotesque', sans-serif; font-weight: 800; font-size: clamp(36px, 5vw, 60px); letter-spacing: -0.03em; line-height: 1">No recent delivery order</h1>
<p style="margin: 0; font-size: 18px; color: #5A3A28; line-height: 1.6">We couldn't find a delivery order placed from this browser. Start a new one from the menu.</p>
<a href="/order" style="display: inline-flex; align-items: center; min-height: 54px; padding: 0 26px; border-radius: 999px; background: #2B1A12; color: #F7F0E4; font-weight: 700; font-size: 16px; text-decoration: none">Order Ahead</a>
</div>) : null}
{has ? (<Fragment>
<div style="display: flex; flex-direction: column; align-items: flex-start; gap: 14px">
<span style="width: 60px; height: 60px; border-radius: 999px; background: #2F6F6A; color: #FFFFFF; display: flex; align-items: center; justify-content: center"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg></span>
<h1 style="margin: 0; font-family: 'Bricolage Grotesque', sans-serif; font-weight: 800; font-size: clamp(36px, 5vw, 60px); letter-spacing: -0.03em; line-height: 1">Prescription received. We'll bring it up.</h1>
<p style="margin: 0; font-size: 18px; color: #5A3A28; line-height: 1.6">{thanks}</p>
</div>

<section aria-label="Order status" style="background: #FFFBF4; border: 1px solid #E3D5BF; border-radius: 24px; padding: clamp(20px, 3vw, 28px); display: flex; flex-direction: column; gap: 18px">
<div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 8px">
<h2 style="margin: 0; font-family: 'Bricolage Grotesque', sans-serif; font-weight: 700; font-size: 22px">Order {no}</h2>
<span style="font-family: 'IBM Plex Mono', monospace; font-size: 14px; color: #5A3A28">Estimated arrival <strong style="color: #2B1A12">{eta}</strong></span>
</div>
<ol style={`list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(${cols}, minmax(0, 1fr)); gap: 8px`}>
{(track).map((t, _i0) => (<Fragment key={_i0}>
<li style="display: flex; flex-direction: column; gap: 8px">
<span style={`height: 8px; border-radius: 999px; background: ${t.bar}`}></span>
<span style={`font-size: 14px; font-weight: 700; color: ${t.fg}`}>{t.label}</span>
<span style="font-family: 'IBM Plex Mono', monospace; font-size: 12px; color: #5A3A28">{t.time}</span>
</li>
</Fragment>))}
</ol>
<p role="status" style={`margin: 0; padding: 12px 14px; border-radius: 12px; background: ${noteBg}; color: ${noteFg}; font-size: 14px; line-height: 1.5`}>{note}</p>
</section>

<div style="display: flex; flex-wrap: wrap; gap: 20px; align-items: stretch">
<div style="flex: 1 1 340px; min-width: 0; background: #2B1A12; color: #F7F0E4; border-radius: 24px; padding: 24px; display: flex; flex-direction: column; gap: 14px">
<span style="font-family: 'IBM Plex Mono', monospace; font-size: 12px; letter-spacing: 0.12em; text-transform: uppercase; color: #E0A458">Deliver to</span>
<strong style="font-family: 'Bricolage Grotesque', sans-serif; font-size: 26px; line-height: 1.1">{who}</strong>
<div style="display: flex; flex-direction: column; gap: 10px; font-size: 15px; color: #EADBC4">
<span style="display: flex; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px dashed #5A3A28"><span>Department</span><strong style="color: #F7F0E4">{dept}</strong></span>
<span style="display: flex; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px dashed #5A3A28"><span>Floor</span><strong style="color: #F7F0E4">{floor}</strong></span>
<span style="display: flex; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px dashed #5A3A28"><span>Room or station</span><strong style="color: #F7F0E4">{room}</strong></span>
<span style="display: flex; justify-content: space-between; gap: 12px"><span>Payment</span><strong style="color: #F7F0E4">{payTag}</strong></span>
</div>
</div>

<div style="flex: 1 1 340px; min-width: 0; background: #FFFBF4; border: 1px solid #E3D5BF; border-radius: 24px; padding: 24px; display: flex; flex-direction: column; gap: 14px">
<h2 style="margin: 0; font-family: 'Bricolage Grotesque', sans-serif; font-weight: 700; font-size: 22px">When the runner arrives</h2>
<ul style="margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 12px; font-size: 15px; line-height: 1.5; color: #5A3A28">
<li style="display: flex; gap: 12px"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2F6F6A" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex: none; margin-top: 2px"><path d="M5 12.5l4.5 4.5L19 7" /></svg>A Callroom crew member in uniform will confirm your name before handing it over.</li>
<li style="display: flex; gap: 12px"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2F6F6A" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex: none; margin-top: 2px"><path d="M5 12.5l4.5 4.5L19 7" /></svg>Cups are sealed with a tamper sticker and tagged with your order number.</li>
<li style="display: flex; gap: 12px"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2F6F6A" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex: none; margin-top: 2px"><path d="M5 12.5l4.5 4.5L19 7" /></svg>Not at your station? We'll call you. We only leave it at the nurse station if you say so.</li>
</ul>
<div style="display: flex; flex-wrap: wrap; gap: 10px; margin-top: auto">
<a href="tel:09327233849" style="display: inline-flex; align-items: center; min-height: 48px; padding: 0 18px; border-radius: 999px; background: #2F6F6A; color: #FFFFFF; font-weight: 700; text-decoration: none">Call the kiosk</a>
<a href="/order" style="display: inline-flex; align-items: center; min-height: 48px; padding: 0 18px; border-radius: 999px; border: 1.5px solid #2B1A12; color: #2B1A12; font-weight: 700; text-decoration: none">Back to menu</a>
</div>
</div>
</div>

<section style="background: #FFFBF4; border: 1px solid #E3D5BF; border-radius: 24px; padding: 8px 24px 20px">
{items.map((i, k) => (<div key={k} style="display: flex; justify-content: space-between; gap: 12px; padding: 14px 0; border-bottom: 1px dashed #D6C3A5; font-size: 15px"><span>{i.label}</span><span style="font-family: 'IBM Plex Mono', monospace">{i.price}</span></div>))}
<div style="display: flex; justify-content: space-between; gap: 12px; padding: 14px 0; border-bottom: 1px dashed #D6C3A5; font-size: 15px"><span>Delivery inside the hospital</span><span style="font-family: 'IBM Plex Mono', monospace; color: #1F4F4B; font-weight: 600">Free</span></div>
<div style="display: flex; justify-content: space-between; padding-top: 14px; font-weight: 800; font-size: 17px"><span>Total</span><span style="font-family: 'IBM Plex Mono', monospace">{total}</span></div>
</section>

</Fragment>) : null}
</div>
</div>
      </Fragment>
    );
  }
}

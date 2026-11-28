// Generated from the Claude Design component StaffDeliveries.dc.html; markup and styles kept verbatim,
// then wired to the Apps Script (staff key, live orders, status changes, pause switch).
// The page itself should also sit behind Cloudflare Access (see integrations/google-apps-script/README.md).
import { Fragment } from 'preact';
import { DCLogic } from '../../lib/dc.js';
import { peso } from '../../lib/catalog.js';
import { HAS_BACKEND, staffCall, peso2 } from '../../lib/orders.js';

const KEY_STORE = 'callroom:staff-key';
const POLL_MS = 20000;
const CHIP = { checking: ['#E0A458', '#2B1A12', 'Check payment'], new: ['#E0A458', '#2B1A12', 'New'], preparing: ['#F1E3CC', '#6B3F14', 'Preparing'],
  out_for_delivery: ['#DCEBE8', '#1F4F4B', 'Out for delivery'], ready: ['#DCEBE8', '#1F4F4B', 'Ready'], delivered: ['#E3D5BF', '#5A3A28', 'Delivered'],
  picked_up: ['#E3D5BF', '#5A3A28', 'Picked up'], issue: ['#F3DCD3', '#7A2E1C', 'Issue'] };
const NEXT = { delivery: { checking: 'preparing', new: 'preparing', preparing: 'out_for_delivery', out_for_delivery: 'delivered' },
  pickup: { checking: 'preparing', new: 'preparing', preparing: 'ready', ready: 'picked_up' } };
const ACTION = { checking: ['Payment received · start', '#2B1A12', '#F7F0E4'], new: ['Start preparing', '#2B1A12', '#F7F0E4'],
  preparing: ['Out for delivery', '#2F6F6A', '#FFFFFF'], out_for_delivery: ['Mark delivered', '#E0A458', '#2B1A12'], ready: ['Picked up', '#E0A458', '#2B1A12'] };
const DONE = ['delivered', 'picked_up'];
const to12 = (hm) => { const [h, m] = String(hm || '0:0').split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

function beep() {
  try {
    const ctx = beep.ctx || (beep.ctx = new (window.AudioContext || window.webkitAudioContext)());
    [0, 0.25].forEach((t) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = 880; g.gain.value = 0.25;
      o.connect(g); g.connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.18);
    });
  } catch { /* no audio */ }
}

class Logic extends DCLogic {
constructor(p) {
super(p);
this.state = { key: '', keyInput: '', authError: '', data: null, error: '', tab: 'delivery', busy: '', soundOn: false, fresh: [], proof: null, loadedOnce: false };
this.seen = null;
}
componentDidMount() {
let key = '';
try { key = localStorage.getItem(KEY_STORE) || ''; } catch { /* ignore */ }
this.setState({ key, mounted: true }, () => { if (key) this.refresh(); });
this.timer = setInterval(() => { if (this.state.key && !document.hidden) this.refresh(); }, POLL_MS);
}
componentWillUnmount() { clearInterval(this.timer); }
async refresh() {
try {
const data = await staffCall(this.state.key, 'list');
const active = data.orders.filter((o) => o.status === 'checking' || o.status === 'new').map((o) => o.orderNo);
let fresh = this.state.fresh;
if (this.seen) {
const added = active.filter((no) => !this.seen.has(no));
if (added.length) { fresh = fresh.concat(added); if (this.state.soundOn) beep(); }
}
this.seen = new Set(data.orders.map((o) => o.orderNo));
this.setState({ data, error: '', fresh: fresh.filter((no) => active.includes(no)), loadedOnce: true });
} catch (err) {
if (/not accepted|UNAUTHORIZED/i.test(err.message)) { this.signOut('That staff key wasn’t accepted. Enter it again.'); return; }
this.setState({ error: `Couldn’t refresh (${err.message}). Retrying…` });
}
}
signIn(e) {
e.preventDefault();
const key = this.state.keyInput.trim();
if (!key) return;
try { localStorage.setItem(KEY_STORE, key); } catch { /* ignore */ }
this.seen = null;
this.setState({ key, keyInput: '', authError: '' }, () => this.refresh());
}
signOut(msg = '') {
try { localStorage.removeItem(KEY_STORE); } catch { /* ignore */ }
this.setState({ key: '', data: null, authError: msg });
}
async update(orderNo, to) {
this.setState({ busy: orderNo });
try { await staffCall(this.state.key, 'update', { orderNo, to }); } catch (err) { this.setState({ error: err.message }); }
this.setState({ busy: '' });
this.refresh();
}
async togglePause() {
const paused = !(this.state.data && this.state.data.paused);
try { await staffCall(this.state.key, 'pause', { paused }); } catch (err) { this.setState({ error: err.message }); }
this.refresh();
}
async showProof(orderNo) {
this.setState({ proof: { orderNo, dataUrl: '' } });
try { const r = await staffCall(this.state.key, 'proof', { orderNo }); this.setState({ proof: { orderNo, dataUrl: r.dataUrl } }); }
catch (err) { this.setState({ proof: { orderNo, dataUrl: '', error: err.message } }); }
}
renderVals() {
const s = this.state;
const data = s.data;
const orders = (data && data.orders) || [];
const tab = s.tab;
const now = data ? new Date(data.now).getTime() : Date.now();
const mins = (iso) => Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
const view = (o) => {
const c = CHIP[o.status] || CHIP.new;
const act = ACTION[o.status];
const nextStatus = (NEXT[o.mode] || {})[o.status];
const active = !!nextStatus;
const checking = o.status === 'checking';
const amount = o.total !== '' && o.total !== null ? Number(o.total) : 0;
const pay = o.paymentMethod === 'qrph_manual' ? (o.paymentStatus === 'confirmed' ? 'Paid · QR Ph' : 'QR Ph · checking')
: o.paymentMethod === 'cash_on_delivery' ? (o.paymentStatus === 'collected' ? 'Paid · cash' : `Collect ${peso(amount)} cash`) : `Pay at kiosk · ${peso(amount)}`;
return {
no: o.orderNo, status: c[2], chipBg: c[0], chipFg: c[1], name: o.recipientName || o.name, phone: o.phone, tel: 'tel:' + String(o.phone).replace(/[^\d+]/g, ''),
where: o.mode === 'delivery' ? `${o.department} · ${o.roomStation}` : `Pickup at the kiosk${o.slotLabel ? ' · ' + o.slotLabel : ''}`,
items: String(o.items || '').split('\n').join(' · '),
when: o.mode === 'delivery' ? (/^ASAP/.test(o.slotLabel) ? `ASAP · ordered ${mins(o.createdAt)} min ago` : o.slotLabel) : `ordered ${mins(o.createdAt)} min ago`,
pay, payFg: /^Paid/.test(pay) ? '#1F4F4B' : '#8A4F17',
checking, amount: peso2(amount), ref: o.paymentRef, hasProof: !!o.hasProof, viewProof: (e) => { e.preventDefault(); this.showProof(o.orderNo); },
dup: o.refDuplicateOf ? `This Ref No. was already used on ${o.refDuplicateOf}. Check the account carefully.` : '',
hasNote: !!o.notes, note: o.notes, active, busy: s.busy === o.orderNo,
action: act ? (o.mode === 'pickup' && o.status === 'preparing' ? 'Ready for pickup' : act[0]) : '', btnBg: act ? act[1] : '#2B1A12', btnFg: act ? act[2] : '#F7F0E4',
advance: () => this.update(o.orderNo, nextStatus), issue: () => this.update(o.orderNo, 'issue'),
isNew: s.fresh.includes(o.orderNo),
};
};
const mine = orders.filter((o) => o.mode === tab);
const open = mine.filter((o) => !DONE.includes(o.status));
let groups;
if (tab === 'delivery') {
const floors = [];
open.forEach((o) => { if (!floors.includes(o.floor)) floors.push(o.floor); });
floors.sort();
groups = floors.map((f) => { const list = open.filter((o) => o.floor === f); return { floor: f || 'No floor', orders: list.map(view), count: list.filter((o) => o.status !== 'issue').length }; });
} else {
groups = open.length ? [{ floor: 'Pickup orders', orders: open.map(view), count: open.filter((o) => o.status !== 'issue').length }] : [];
}
const doneList = mine.filter((o) => DONE.includes(o.status)).map((o) => ({ no: o.orderNo, where: o.mode === 'delivery' ? `${o.floor} · ${o.department}` : 'Pickup', min: o.minutesToDeliver === '' ? '—' : o.minutesToDeliver }));
const timed = doneList.filter((d) => d.min !== '—');
const n = (st) => mine.filter((o) => st.includes(o.status)).length;
const paused = !!(data && data.paused);
const today = new Date(now).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Manila' }).replace(',', '');
const tabsDef = [['delivery', 'Deliveries'], ['pickup', 'Pickup orders']];
return {
signedIn: !!s.key, signedOut: s.mounted && !s.key, noBackend: !HAS_BACKEND, keyInput: s.keyInput, authError: s.authError,
onKey: (e) => this.setState({ keyInput: e.currentTarget.value }), signIn: (e) => this.signIn(e), signOut: () => this.signOut(),
loading: !!s.key && !s.loadedOnce, error: s.error,
title: tab === 'delivery' ? 'Deliveries' : 'Pickup orders', today: `Today · ${today}`,
tabs: tabsDef.map(([id, label]) => { const sel = id === tab; const count = orders.filter((o) => o.mode === id && (o.status === 'checking' || o.status === 'new')).length;
return { label, count, sel: sel ? 'true' : 'false', bg: sel ? '#E0A458' : '#3A261B', fg: sel ? '#2B1A12' : '#F7F0E4', pick: () => this.setState({ tab: id }) }; }),
paused, pausedStr: paused ? 'true' : 'false',
pauseLabel: paused ? 'Resume delivery' : 'Pause delivery', pauseBg: paused ? '#E0A458' : '#3A261B', pauseFg: paused ? '#2B1A12' : '#F7F0E4',
togglePause: () => this.togglePause(),
hasNew: s.fresh.some((no) => mine.some((o) => o.orderNo === no)), soundOn: s.soundOn,
enableSound: () => { beep(); this.setState({ soundOn: true }); },
counts: [{ label: 'New', n: n(['checking', 'new']), color: '#E0A458' }, { label: 'Preparing', n: n(['preparing']), color: '#F1E3CC' },
{ label: tab === 'delivery' ? 'Out' : 'Ready', n: n(tab === 'delivery' ? ['out_for_delivery'] : ['ready']), color: '#A9CCC6' }, { label: tab === 'delivery' ? 'Delivered' : 'Picked up', n: doneList.length, color: '#F7F0E4' }],
groups, empty: s.loadedOnce && !groups.length,
done: doneList, doneCount: doneList.length, avgMin: timed.length ? Math.round(timed.reduce((a, d) => a + Number(d.min), 0) / timed.length) : '—',
doneTitle: tab === 'delivery' ? 'Delivered today' : 'Picked up today',
hours: data ? `Delivery hours: ${to12(data.deliveryStart)} – ${to12(data.deliveryEnd)} · Free inside the hospital` : 'Delivery hours: 6:30 AM – 4:00 PM · Free inside the hospital',
proof: s.proof, closeProof: () => this.setState({ proof: null }),
};
}
}

export default class StaffDeliveriesBody extends Logic {
  render() {
    const { authError, avgMin, closeProof, counts, done, doneCount, doneTitle, empty, enableSound, error, groups, hasNew, hours, keyInput, loading, noBackend, onKey, pauseBg, pauseFg, pauseLabel, paused, pausedStr, proof, signIn, signOut, signedIn, signedOut, soundOn, tabs, title, today, togglePause } = this.renderVals();
    return (
      <Fragment>
<div style="width: 100%; max-width: 560px; margin: 0 auto; min-height: 100vh; background: #F7F0E4; font-family: 'DM Sans', system-ui, sans-serif; color: #2B1A12">

{signedOut ? (<form onSubmit={signIn} style="margin: 48px 16px; padding: 24px; border-radius: 24px; background: #FFFBF4; border: 1px solid #E3D5BF; display: flex; flex-direction: column; gap: 14px">
<img src="/images/logo.webp" alt="" style="width: 56px; height: 56px; border-radius: 999px" />
<h1 style="margin: 0; font-family: 'Bricolage Grotesque', sans-serif; font-weight: 800; font-size: 28px">Staff · orders</h1>
<p style="margin: 0; font-size: 15px; color: #5A3A28; line-height: 1.5">Enter the staff key once on this phone. The owner finds it by running <strong>setup</strong> in the Apps Script (Executions log).</p>
{noBackend ? <p role="alert" style="margin: 0; padding: 12px 14px; border-radius: 12px; background: #F3DCD3; color: #7A2E1C; font-size: 14px; font-weight: 700">This site build isn’t connected to the Apps Script (PUBLIC_FORMS_ENDPOINT isn’t set).</p> : null}
<label for="staff-key" style="font-weight: 700; font-size: 14px">Staff key</label>
<input id="staff-key" type="password" autocomplete="current-password" value={keyInput} onInput={onKey} style="min-height: 50px; padding: 0 16px; border-radius: 12px; border: 1.5px solid #D6C3A5; background: #FFFFFF; font-family: inherit; font-size: 16px" />
{authError ? <span role="alert" style="font-size: 13px; color: #9A3520; font-weight: 600">{authError}</span> : null}
<button type="submit" style="min-height: 52px; border-radius: 999px; border: none; background: #2B1A12; color: #F7F0E4; font-family: inherit; font-weight: 800; font-size: 16px; cursor: pointer">Open today’s orders</button>
</form>) : null}
{signedIn ? (<Fragment>
<header style="position: sticky; top: 0; z-index: 5; background: #2B1A12; color: #F7F0E4; padding: 14px 16px; display: flex; flex-direction: column; gap: 12px">
<div style="display: flex; align-items: center; justify-content: space-between; gap: 10px">
<div style="display: flex; align-items: center; gap: 10px">
<img src="/images/logo.webp" alt="" style="width: 36px; height: 36px; border-radius: 999px; display: block" />
<div style="display: flex; flex-direction: column; line-height: 1.15"><strong style="font-family: 'Bricolage Grotesque', sans-serif; font-size: 18px">{title}</strong><span style="font-family: 'IBM Plex Mono', monospace; font-size: 11px; color: #EADBC4">{today}</span></div>
</div>
<button type="button" aria-pressed={pausedStr} onClick={togglePause} style={`min-height: 44px; padding: 0 14px; border-radius: 999px; border: none; background: ${pauseBg}; color: ${pauseFg}; font-family: inherit; font-weight: 800; font-size: 14px; cursor: pointer`}>{pauseLabel}</button>
</div>
<div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px">
{(counts).map((c, _i0) => (<Fragment key={_i0}>
<div style="padding: 8px 6px; border-radius: 12px; background: #3A261B; display: flex; flex-direction: column; align-items: center; gap: 2px"><strong style={`font-family: 'Bricolage Grotesque', sans-serif; font-size: 20px; color: ${c.color}`}>{c.n}</strong><span style="font-size: 11px; color: #EADBC4">{c.label}</span></div>
</Fragment>))}
</div>
<div role="tablist" aria-label="Order type" style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px">
{tabs.map((t) => (<button key={t.label} type="button" role="tab" aria-selected={t.sel} onClick={t.pick} style={`min-height: 44px; border-radius: 12px; border: none; background: ${t.bg}; color: ${t.fg}; font-family: inherit; font-weight: 800; font-size: 14px; cursor: pointer`}>{t.label}{t.count ? ` · ${t.count} new` : ''}</button>))}
</div>
</header>

{(paused) ? (<Fragment>
<div role="status" style="margin: 12px 16px 0; padding: 12px 14px; border-radius: 14px; background: #F3DCD3; color: #7A2E1C; font-size: 14px; font-weight: 700">Delivery is paused. Customers only see Pickup until you turn it back on.</div>
</Fragment>) : null}
{!soundOn ? (<button type="button" onClick={enableSound} style="display: block; width: calc(100% - 32px); margin: 12px 16px 0; min-height: 48px; border-radius: 14px; border: 1.5px dashed #2B1A12; background: #FFFBF4; color: #2B1A12; font-family: inherit; font-weight: 800; font-size: 14px; cursor: pointer">Tap to turn on sound alerts for new orders</button>) : null}
{error ? (<div role="alert" style="margin: 12px 16px 0; padding: 12px 14px; border-radius: 14px; background: #F3DCD3; color: #7A2E1C; font-size: 14px; font-weight: 700">{error}</div>) : null}
{(hasNew) ? (<Fragment>
<div role="status" style="margin: 12px 16px 0; padding: 12px 14px; border-radius: 14px; background: #E0A458; color: #2B1A12; font-size: 14px; font-weight: 800; display: flex; align-items: center; gap: 10px"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" /></svg>New order · sound alert on</div>
</Fragment>) : null}

<div style="padding: 12px 16px 24px; display: flex; flex-direction: column; gap: 18px">
{(groups).map((g, _i0) => (<Fragment key={_i0}>
<section style="display: flex; flex-direction: column; gap: 10px">
<h2 style="margin: 0; display: flex; align-items: center; justify-content: space-between; font-family: 'Bricolage Grotesque', sans-serif; font-weight: 800; font-size: 20px">{g.floor}<span style="font-family: 'IBM Plex Mono', monospace; font-size: 12px; font-weight: 600; color: #5A3A28">{g.count} active</span></h2>
{(g.orders).map((o, _i1) => (<Fragment key={_i1}>
<article style="background: #FFFBF4; border: 1px solid #E3D5BF; border-radius: 18px; padding: 14px; display: flex; flex-direction: column; gap: 10px">
<div style="display: flex; justify-content: space-between; align-items: center; gap: 8px">
<span style="font-family: 'IBM Plex Mono', monospace; font-weight: 600; font-size: 14px">{o.no}</span>
<span style={`padding: 4px 10px; border-radius: 999px; background: ${o.chipBg}; color: ${o.chipFg}; font-weight: 800; font-size: 12px`}>{o.status}</span>
</div>
<div style="display: flex; flex-direction: column; gap: 2px">
<strong style="font-size: 17px">{o.name}{o.isNew ? <span style="margin-left: 8px; padding: 2px 8px; border-radius: 999px; background: #E0A458; color: #2B1A12; font-size: 11px; font-weight: 800; vertical-align: middle">NEW</span> : null}</strong>
<a href={o.tel} style="font-size: 14px; color: #8A4F17; font-weight: 700">{o.phone}</a>
<span style="font-size: 14px; color: #5A3A28">{o.where}</span>
</div>
<div style="font-size: 14px; color: #2B1A12; line-height: 1.5">{o.items}</div>
<div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 13px">
<span style="font-family: 'IBM Plex Mono', monospace; color: #5A3A28">{o.when}</span>
<span style={`font-weight: 800; color: ${o.payFg}`}>{o.pay}</span>
</div>
{(o.checking) ? (<Fragment><div style="display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border-radius: 12px; background: #FDF3E3; border: 1px solid #E0A458; font-size: 13px; color: #2B1A12"><strong style="font-size: 14px">Check QR payment of {o.amount}</strong><span>Ref {o.ref} · find it in the GCash or bank app before preparing</span>{o.hasProof ? <a href="#" onClick={o.viewProof} style="color: #8A4F17; font-weight: 700; min-height: 24px">View receipt screenshot</a> : <span style="color: #5A3A28">No receipt screenshot · match the amount and Ref No.</span>}{o.dup ? <strong role="alert" style="color: #7A2E1C">⚠ {o.dup}</strong> : null}</div></Fragment>) : null}
{(o.hasNote) ? (<Fragment><p style="margin: 0; padding: 8px 10px; border-radius: 10px; background: #F7F0E4; font-size: 13px; color: #5A3A28">Note: {o.note}</p></Fragment>) : null}
{(o.active) ? (<Fragment>
<div style="display: flex; gap: 8px">
<button type="button" onClick={o.advance} disabled={o.busy} style={`flex: 1 1 auto; min-height: 48px; border-radius: 14px; border: none; background: ${o.btnBg}; color: ${o.btnFg}; font-family: inherit; font-weight: 800; font-size: 15px; cursor: pointer`}>{o.busy ? 'Saving…' : o.action}</button>
<button type="button" onClick={o.issue} disabled={o.busy} aria-label={`Report an issue with ${o.no}`} style="min-height: 48px; padding: 0 14px; border-radius: 14px; border: 1.5px solid #D6C3A5; background: #FFFFFF; color: #7A2E1C; font-family: inherit; font-weight: 700; font-size: 14px; cursor: pointer">Issue</button>
</div>
</Fragment>) : null}
</article>
</Fragment>))}
</section>
</Fragment>))}

{loading ? <p style="margin: 0; font-size: 15px; color: #5A3A28">Loading today’s orders…</p> : null}
{empty ? <p style="margin: 0; padding: 16px; border-radius: 14px; background: #FFFBF4; border: 1px dashed #D6C3A5; font-size: 15px; color: #5A3A28; text-align: center">No open orders right now. New ones appear here within 20 seconds.</p> : null}
<details style="background: #FFFBF4; border: 1px solid #E3D5BF; border-radius: 18px; padding: 0 14px">
<summary style="min-height: 52px; display: flex; align-items: center; justify-content: space-between; cursor: pointer; font-weight: 800; list-style: none">{doneTitle}<span style="font-family: 'IBM Plex Mono', monospace; font-size: 13px; color: #5A3A28">{doneCount} orders · avg {avgMin} min</span></summary>
<div style="padding-bottom: 12px; display: flex; flex-direction: column; gap: 8px">
{(done).map((d, _i0) => (<Fragment key={_i0}>
<div style="display: flex; justify-content: space-between; gap: 8px; font-size: 14px; padding: 8px 0; border-top: 1px dashed #D6C3A5"><span><strong style="font-family: 'IBM Plex Mono', monospace">{d.no}</strong> · {d.where}</span><span style="font-family: 'IBM Plex Mono', monospace; color: #5A3A28">{d.min} min</span></div>
</Fragment>))}
</div>
</details>
<p style="margin: 0; font-size: 12px; color: #5A3A28; text-align: center">{hours}</p>
<button type="button" onClick={signOut} style="align-self: center; min-height: 44px; padding: 0 16px; border: none; background: transparent; color: #8A4F17; font-family: inherit; font-weight: 700; font-size: 13px; text-decoration: underline; cursor: pointer">Sign out of this phone</button>
</div>
</Fragment>) : null}
{proof ? (<div role="dialog" aria-modal="true" aria-label={`Receipt screenshot for ${proof.orderNo}`} onClick={closeProof} style="position: fixed; inset: 0; z-index: 50; background: rgba(43, 26, 18, 0.8); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 16px">
{proof.dataUrl ? <img src={proof.dataUrl} alt={`Receipt screenshot for ${proof.orderNo}`} style="max-width: 100%; max-height: 80vh; border-radius: 12px; background: #FFFFFF" /> : <p style="color: #F7F0E4; font-weight: 700">{proof.error || 'Loading receipt…'}</p>}
<p style="margin: 0; color: #F7F0E4; font-size: 13px; text-align: center">Always confirm the payment in the GCash or bank app. Screenshots can be faked or reused.</p>
<button type="button" onClick={closeProof} style="min-height: 48px; padding: 0 22px; border-radius: 999px; border: none; background: #F7F0E4; color: #2B1A12; font-family: inherit; font-weight: 800; cursor: pointer">Close</button>
</div>) : null}
</div>
      </Fragment>
    );
  }
}

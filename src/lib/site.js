// Site-wide details and routes.
export const ROUTES = {
  Home: '/',
  OurMenu: '/menu',
  Menu: '/order',
  Cart: '/cart',
  Checkout: '/checkout',
  Confirmation: '/order/confirmed',
  Events: '/coffee-cart-events',
  Booking: '/coffee-cart-events-booking-now',
  About: '/about-us',
  Visit: '/visit-us',
  Faq: '/faq',
  Blog: '/blogs',
  Account: '/account',
};

export const CONTACT = {
  phone: '0932 723 3849',
  tel: 'tel:09327233849',
  email: 'thecallroombydc@gmail.com',
  instagram: 'https://www.instagram.com/thecallroombydrcoffee',
  facebook: 'https://www.facebook.com/share/19KisJPYkX/',
};

// What is next to the kiosk, for the Visit Us directions. Leave empty until confirmed.
export const KIOSK_LANDMARK = '';

// Extra addresses that get a copy (CC) of every order and coffee cart booking request.
// Requests always go to CONTACT.email; the public contact email on the site doesn't change.
export const REQUESTS_CC = ['redmelitante@gmail.com'];

// Optional form endpoint (e.g. Formspree, Make, Google Apps Script) that receives orders and
// booking requests as JSON. Without it, requests are handed off to email so nothing is lost.
export const FORMS_ENDPOINT = import.meta.env.PUBLIC_FORMS_ENDPOINT || '';

// Whether the form endpoint also accepts pickup orders. The Apps Script
// (integrations/google-apps-script/Code.gs) handles bookings (action "book") and orders
// (action "order"), so orders are POSTed to it. Set to false to send orders through the
// email-app hand-off instead (To CONTACT.email, CC REQUESTS_CC).
export const FORMS_HANDLES_ORDERS = true;

// Payment: our own static QR Ph code (GCash, Maya or any bank app), checked by staff by hand,
// plus cash on delivery for in-hospital delivery orders. No payment gateway yet.
// To replace the QR, swap public/images/qrph-gcash.png (keep the name) and update the
// account name here or in the Settings tab of the orders Sheet (qr_account_name).
export const QR_IMAGE = '/images/qrph-gcash.png';
export const QR_ACCOUNT_NAME = 'R** AD***N M. · GCash';

// Customer accounts need the backend's auth. Until then, My account shows orders, bookings and
// details saved in this browser, and the sign-in / register forms stay hidden.
export const ACCOUNTS_ENABLED = false;

// About page, "Drink Coffee and Do Good": the cause or community work the cups support.
// Leave empty to show the heading and lettering without a description.
export const DO_GOOD_TEXT = '';

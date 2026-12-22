/**
 * TaskFlow Mobile E2E Tests
 *
 * These tests require:
 *   1. A running native app (built with `detox build` or `npx expo run`)
 *   2. The TaskFlow backend running on localhost:8080
 *   3. An iOS Simulator or Android Emulator
 *
 * Run:
 *   detox test --configuration ios.sim.debug
 *   detox test --configuration android.emu.release
 */

import { device, element, by, expect, waitFor } from 'detox';

const relaunch = () => device.launchApp({ newInstance: true });
// Cold launches on hosted macOS runners vary widely (34-57 s in passing nightlies, 82 s plus a
// premature "ready" on 2026-11-01, which ran the hook past Jest's 120 s testTimeout), so the
// hook gets its own budget.
const RELAUNCH_TIMEOUT_MS = 240_000;

// Bounded waits. On the hosted iOS runner the freshly booted simulator keeps the 3-core machine at
// a load average of 300-680 for the whole run (BENCHMARKS §71). Most of a step's time there goes
// into Detox's own wait for the app to go idle (animations, timers, in-flight network requests)
// before each action, which has no limit of its own: only Jest's testTimeout caps it. Measured with
// the [e2e-wait] lines (run 43440581632, load up to 543): booking screen 6.9 s (the budget had been
// 10 s), receipt 0.2 s, admin dashboard 8.1 s, while whole steps took
// up to 45 s there and 77 s in other runs. A screen that never appears still fails.
const BOOKING_SCREEN_MS = 30_000;
const RECEIPT_MS = 45_000;
// The test's own requests. The backend shares the runner with the simulator: a cancellation took
// 71 s there at load 620 while the machine was swapping (run 51124904625).
const BACKEND_REQUEST_MS = 90_000;
const ADMIN_DASHBOARD_MS = 90_000;
// Not measured yet: a screen or list that needs one or two backend answers, as the ones above.
const BACKEND_UI_MS = 45_000;

// Prints how long a bounded wait took against its budget ("[e2e-wait] ..."), so nightly logs show
// the remaining headroom per wait instead of only whole-test durations.
const timed = async <T,>(what: string, budgetMs: number, wait: () => Promise<T>): Promise<T> => {
  const start = Date.now();
  try {
    return await wait();
  } finally {
    console.log(`[e2e-wait] ${what}: ${Date.now() - start} ms of ${budgetMs} ms`);
  }
};

// ---------- Backend helpers: what a test needs to exist, and what the server really saved ----------

const API = 'http://localhost:8080/api/v1';

const api = async (method: string, path: string, body?: object, token?: string) => {
  const response = await timed(`${method} ${path.split('?')[0]}`, BACKEND_REQUEST_MS, () =>
    fetch(`${API}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(BACKEND_REQUEST_MS),
    }),
  );
  if (!response.ok) throw new Error(`${method} ${path.split('?')[0]}: HTTP ${response.status}`);
  return response.status === 204 ? null : response.json();
};

interface Booking {
  id: number;
  publicId: string;
  customerName: string;
  customerEmail: string;
  bookingDate: string;
  bookingTime: string;
  status: string;
}

const BARBER = 'Alex the Barber';
const SERVICE = 'Classic Haircut';
const SLOTS = ['09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00'];

/** The shop's first open day after today (its zone is UTC in the demo data, closed on Sunday). */
const nextOpenDay = () => {
  const day = new Date();
  do day.setUTCDate(day.getUTCDate() + 1);
  while (day.getUTCDay() === 0);
  return day.toISOString().slice(0, 10);
};

const freeSlots = async (bookingDate: string): Promise<string[]> => {
  const query = new URLSearchParams({ barberName: BARBER, bookingDate, serviceType: SERVICE });
  const busy: string[] = await api('GET', `/appointments/public/busy-slots?${query}`);
  return SLOTS.filter((slot) => !busy.includes(slot));
};

// Released after each flow, also when a step failed, so repeated runs do not consume slots. Not a
// step: a slow or failed release says nothing about the app, and the next flow tries it again.
const bookings: Pick<Booking, 'publicId' | 'customerEmail'>[] = [];

const releaseBookings = async () => {
  for (const booking of bookings.splice(0)) {
    const { publicId, customerEmail: email } = booking;
    await api('PUT', `/appointments/public/cancel/${encodeURIComponent(publicId)}`, { email }).catch(
      (error) => {
        console.warn(`[e2e] booking not released: ${error}`);
        bookings.push(booking);
      },
    );
  }
};

const book = async (customerName: string, bookingDate: string, bookingTime: string) => {
  const booking: Booking = await api('POST', '/appointments', {
    customerName,
    customerEmail: `detox-${Date.now()}@example.com`,
    customerPhone: '15551234567',
    barberName: BARBER,
    serviceType: SERVICE,
    bookingDate,
    bookingTime,
  });
  bookings.push(booking);
  return booking;
};

/** The booking as the server has it now. */
const savedBooking = async ({ id }: Booking): Promise<Booking> => {
  const { accessToken } = await api('POST', '/auth/mobile/login', {
    username: 'admin',
    password: 'admin-password',
  });
  try {
    return await api('GET', `/appointments/${id}`, undefined, accessToken);
  } finally {
    await api('POST', '/auth/logout', undefined, accessToken);
  }
};

type Step = (title: string, fn: () => Promise<void>) => void;

// Each flow launches the app once and its tests run in order, each one continuing on the screen
// the previous one left. A cold launch per test cost 6-40 s on hosted macOS runners, and every
// wizard test walked all the earlier steps again. (An in-place JS reload is no substitute: on
// React Native 0.88 device.reloadReactNative brings the Home ScrollView back scrolled down.)
// Once a step fails or times out, the rest of its flow fails at once and names it, instead of
// waiting out its own timeouts on a screen the flow never reached.
const flow = (name: string, defineSteps: (step: Step) => void) =>
  describe(name, () => {
    let unfinished: string | undefined;
    beforeAll(relaunch, RELAUNCH_TIMEOUT_MS);
    afterAll(releaseBookings, RELAUNCH_TIMEOUT_MS);
    defineSteps((title, fn) =>
      it(title, async () => {
        if (unfinished) throw new Error(`Not run: the earlier step "${unfinished}" did not pass`);
        unfinished = title;
        await fn();
        unfinished = undefined;
      }),
    );
  });

// Detox never scrolls by itself, and iOS does not resize the window for the keyboard: the field
// or button below the focused input sits behind it until the scroll view is moved. iOS also
// requires 100% visibility before replaceText/tap.
const scrollIntoView = (matcher: ReturnType<typeof by.id>, scrollViewId: string, percent = 100) =>
  waitFor(element(matcher))
    .toBeVisible(percent)
    .whileElement(by.id(scrollViewId))
    .scroll(150, 'down');

// Detox regex matchers must match the WHOLE id on both platforms (Kotlin Regex.matches, and a
// full-range NSRegularExpression match on iOS): a prefix such as /^booking-day-/ matches nothing.
const BOOKING_DAY = /^booking-day-\d{4}-\d{2}-\d{2}$/;
const AVAILABLE_SLOT = /^booking-slot-available-\d{2}:\d{2}$/;

// Detox starts the Android app outside touch mode (the generated DetoxTest uses
// ActivityTestRule(MainActivity, initialTouchMode = false)). Android then focuses the first
// focusable view to appear, and the Home ScrollView scrolls to keep it on screen: when a lookbook
// "Book This Look" button wins that race, the hero, Sign In included, starts ~4,200 px above the
// viewport (a button nearer the top can also leave it partly scrolled, cutting through the hero
// title). A user is in touch mode and never sees this; scroll back to the top before using it.
const scrollHomeToTop = () => element(by.id('home-scroll-view')).scrollTo('top');

// On iOS the open keyboard covers the next control, and the scroll view shifts the content to keep
// the focused field above it; Detox's visibility check ignores the keyboard. Close it with Return
// after each field, as a user would. Android needs none of this (Espresso's replaceText never
// opens the keyboard), and the IME action there swallowed the Sign In tap.
const closeKeyboard = async (id: string) => {
  if (device.getPlatform() === 'ios') await element(by.id(id)).tapReturnKey();
};

const openSignIn = async () => {
  await scrollHomeToTop();
  await scrollIntoView(by.text('Sign In / Register'), 'home-scroll-view');
  await element(by.text('Sign In / Register')).tap();
};

flow('Guest Booking Flow', (step) => {
  step('displays the home screen on launch', async () => {
    // Android may start with Home scrolled to whichever button took focus at launch.
    await scrollHomeToTop();
    // The Hero section title should be visible
    await expect(element(by.text('LUXURY BARBER SCHEDULER'))).toBeVisible();
    // The Book Appointment CTA on the home screen
    await scrollIntoView(by.id('home-book-appointment-btn'), 'home-scroll-view');
  });

  step('navigates to booking screen via Book tab', async () => {
    // Tap the bottom tab "Book" using testID
    await element(by.id('tab-booking')).tap();
    // The booking screen header should appear (uppercase due to textTransform)
    await timed('booking screen', BOOKING_SCREEN_MS, () =>
      waitFor(element(by.text('BOOKING ASSISTANT')))
        .toBeVisible()
        .withTimeout(BOOKING_SCREEN_MS),
    );
  });

  step('completes Step 1: selects a treatment', async () => {
    // Scroll down to make "Continue to Stylist" button fully visible
    await waitFor(element(by.text('Continue to Stylist')))
      .toBeVisible()
      .whileElement(by.id('booking-scroll-view'))
      .scroll(200, 'down');
    await element(by.text('Continue to Stylist')).tap();
    await expect(element(by.text('SELECT BARBER'))).toBeVisible();
  });

  step('completes Step 2: selects a barber', async () => {
    // Scroll down to "Continue" button (No Preference stays selected)
    await waitFor(element(by.text('Continue')))
      .toBeVisible()
      .whileElement(by.id('booking-scroll-view'))
      .scroll(200, 'down');
    await element(by.text('Continue')).tap();
    await expect(element(by.text('SELECT OPERATING DAY'))).toBeVisible();
  });

  step('completes Step 3: picks a date and a free slot', async () => {
    // A future displayed operating day avoids the current day's last-slot cutoff. Pick an
    // actually available slot rather than assuming the wizard's default is still free.
    await element(by.id('booking-scroll-view')).scrollTo('top');
    await element(by.id(BOOKING_DAY)).atIndex(1).tap();
    await waitFor(element(by.id(AVAILABLE_SLOT)).atIndex(0))
      .toBeVisible()
      .whileElement(by.id('booking-scroll-view'))
      .scroll(150, 'down');
    await element(by.id(AVAILABLE_SLOT)).atIndex(0).tap();

    await waitFor(element(by.text('Continue')))
      .toBeVisible()
      .whileElement(by.id('booking-scroll-view'))
      .scroll(200, 'down');
    await element(by.text('Continue')).tap();

    await expect(element(by.text('4. Contact Details & Summary'))).toBeVisible();
  });

  step('submits a guest booking and displays its receipt', async () => {
    const email = `detox-${Date.now()}@example.com`;

    // Fill in contact details using replaceText for fast, keyboard-layout-agnostic entry
    await scrollIntoView(by.id('customer-name-input'), 'booking-scroll-view');
    await element(by.id('customer-name-input')).replaceText('John Smith');
    await scrollIntoView(by.id('customer-email-input'), 'booking-scroll-view');
    await element(by.id('customer-email-input')).replaceText(email);
    await scrollIntoView(by.id('customer-phone-input'), 'booking-scroll-view');
    await element(by.id('customer-phone-input')).replaceText('15551234567');

    await waitFor(element(by.text('Confirm & Request Booking')))
      .toBeVisible()
      .whileElement(by.id('booking-scroll-view'))
      .scroll(200, 'down');
    await element(by.text('Confirm & Request Booking')).tap();
    await timed('receipt', RECEIPT_MS, () =>
      waitFor(element(by.text('Booking Confirmation')))
        .toBeVisible()
        .withTimeout(RECEIPT_MS),
    );

    const attributes = await element(by.id('receipt-booking-code')).getAttributes();
    const publicId = 'text' in attributes ? attributes.text
      : 'label' in attributes ? attributes.label : undefined;
    if (typeof publicId !== 'string' || !publicId) throw new Error('Receipt has no booking code');
    bookings.push({ publicId, customerEmail: email });
  });
});

flow('Lookbook Flow', (step) => {
  step('takes a lookbook card straight to choosing a stylist', async () => {
    await scrollHomeToTop();
    await scrollIntoView(by.id('lookbook-book-2'), 'home-scroll-view'); // Modern Skin Fade
    await element(by.id('lookbook-book-2')).tap();
    // Not the "Lookbook Style selected" banner: it leaves after 4.5 s, less than one idle wait on a
    // loaded iOS runner. A card whose service was not found would stay on the treatment step.
    await timed('stylist step', BOOKING_SCREEN_MS, () =>
      waitFor(element(by.text('SELECT BARBER')))
        .toBeVisible()
        .withTimeout(BOOKING_SCREEN_MS),
    );
  });

  step('keeps the picked service and its category when going back', async () => {
    await scrollIntoView(by.text('Back'), 'booking-scroll-view');
    await element(by.text('Back')).tap();
    await element(by.id('booking-scroll-view')).scrollTo('top');
    await expect(element(by.id('booking-service-2'))).toBeVisible();
    // The Haircuts tab: no beard services, and no "Selected: ..." line, which names a selected
    // service the tab hides (the catalog's first one, a beard trim, had the pick not been applied).
    await expect(element(by.id('booking-service-3'))).not.toExist();
    await expect(element(by.text(/^Selected: .+$/))).not.toExist();
  });
});

flow('Guest Reschedule Flow', (step) => {
  const day = nextOpenDay();
  let booking: Booking;
  let taken: string;
  let free: string;

  const pickSlot = async (slot: string) => {
    await element(by.id('modal-scroll-view')).scrollTo('top');
    await scrollIntoView(by.id(`reschedule-slot-${slot}`), 'modal-scroll-view');
    await element(by.id(`reschedule-slot-${slot}`)).tap();
    await scrollIntoView(by.text('Save new time'), 'modal-scroll-view');
  };

  step('offers new times for a booking proven with its code and email', async () => {
    const [current, ...others] = await freeSlots(day);
    [taken, free] = others;
    booking = await book('Detox Reschedule', day, current);

    await scrollHomeToTop();
    await scrollIntoView(by.text('Manage Booking'), 'home-scroll-view');
    await element(by.text('Manage Booking')).tap();
    await element(by.text('Reschedule an Appointment')).tap();
    await element(by.id('reschedule-reference-input')).replaceText(booking.publicId);
    await closeKeyboard('reschedule-reference-input');
    await element(by.id('reschedule-email-input')).replaceText(booking.customerEmail);
    await closeKeyboard('reschedule-email-input');
    await scrollIntoView(by.text('Choose a new time'), 'modal-scroll-view');
    await element(by.text('Choose a new time')).tap();

    // Android clips the chips of a horizontal row by a pixel (98% visible), so never 100%.
    await scrollIntoView(by.id(`reschedule-day-${day}`), 'modal-scroll-view', 75);
    await element(by.id(`reschedule-day-${day}`)).tap();
    await timed('reschedule slots', BACKEND_UI_MS, () =>
      waitFor(element(by.id(`reschedule-slot-${taken}`)))
        .toExist()
        .withTimeout(BACKEND_UI_MS),
    );
  });

  step('stops offering a slot someone else took in the meantime', async () => {
    await pickSlot(taken);
    await book('Detox Rival', day, taken);
    await element(by.text('Save new time')).tap();

    await timed('refused slot gone', BACKEND_UI_MS, () =>
      waitFor(element(by.id(`reschedule-slot-${taken}`)))
        .not.toExist()
        .withTimeout(BACKEND_UI_MS),
    );
    await expect(
      element(by.text('The selected slot is already booked or unavailable.')),
    ).toExist();
  });

  step('moves the booking to a free slot', async () => {
    await waitFor(element(by.id(`reschedule-slot-${free}`)))
      .toExist()
      .withTimeout(BACKEND_UI_MS);
    await pickSlot(free);
    await element(by.text('Save new time')).tap();
    // The dialog closes once the server has moved the booking.
    await timed('reschedule saved', BACKEND_UI_MS, () =>
      waitFor(element(by.id('reschedule-email-input')))
        .not.toExist()
        .withTimeout(BACKEND_UI_MS),
    );

    const saved = await savedBooking(booking);
    const savedSlot = `${saved.bookingDate} ${saved.bookingTime.slice(0, 5)}`;
    if (savedSlot !== `${day} ${free}`) {
      throw new Error(`The server has the booking at ${savedSlot}, not ${day} ${free}`);
    }
  });
});

// The last two flows: this one leaves the app signed in as the admin, across launches.
flow('Guest Login Flow', (step) => {
  step('navigates to login via Sign In / Register', async () => {
    await openSignIn();
    await expect(element(by.text('Sign In to TaskFlow'))).toBeVisible();
  });

  step('shows validation for empty fields', async () => {
    await element(by.id('login-submit-btn')).tap();
    // Should still be on login screen (no error shown because validation
    // in handleLogin silently returns)
    await expect(element(by.text('Sign In to TaskFlow'))).toBeVisible();
  });

  step('signs in as admin and lands on the dashboard', async () => {
    await element(by.id('login-email-input')).replaceText('admin');
    await closeKeyboard('login-email-input');
    await element(by.id('login-password-input')).replaceText('admin-password');
    await closeKeyboard('login-password-input');
    await scrollIntoView(by.id('login-submit-btn'), 'login-scroll-view');
    await element(by.id('login-submit-btn')).tap();

    // The admin tab navigator replaces the guest stack once the backend accepts the login and the
    // session is written to the Keychain. On a freshly booted simulator those three writes took
    // 27 s (securityd still migrating) while the login itself answered in 450 ms.
    await timed('admin dashboard', ADMIN_DASHBOARD_MS, () =>
      waitFor(element(by.label('Logout')))
        .toBeVisible()
        .withTimeout(ADMIN_DASHBOARD_MS),
    );
    await expect(element(by.text('Sign In to TaskFlow'))).not.toBeVisible();
  });
});

// Its own launch, in the session the login flow saved: iOS offers to save the password seconds
// after a sign-in, and that system sheet covers the whole app (run 51124904625).
flow('Admin Calendar Flow', (step) => {
  let booking: Booking;
  // By id: the dashboard tab stays mounted and lists the same names and Approve buttons.
  const row = () => by.id(`calendar-booking-${booking.id}`);

  // Other flows' bookings may share the day.
  const showRow = async () => {
    await waitFor(element(row())).toExist().withTimeout(BACKEND_UI_MS);
    await scrollIntoView(row(), 'calendar-list', 75);
  };

  step('starts signed in with the saved session', async () => {
    await timed('restored dashboard', ADMIN_DASHBOARD_MS, () =>
      waitFor(element(by.label('Logout')))
        .toBeVisible()
        .withTimeout(ADMIN_DASHBOARD_MS),
    );
  });

  step('shows a booking in the calendar on its day', async () => {
    const day = nextOpenDay();
    booking = await book('Detox Calendar', day, (await freeSlots(day))[0]);

    await element(by.id('tab-admin-calendar')).tap();
    const today = new Date().toISOString().slice(0, 10);
    const daysAhead = (Date.parse(day) - Date.parse(today)) / 86_400_000;
    for (let i = 0; i < daysAhead; i++) await element(by.label('Next day')).tap();
    await timed('calendar booking', BACKEND_UI_MS, showRow);
  });

  step('closes an opened booking when the calendar leaves its day', async () => {
    await element(row()).tap();
    await scrollIntoView(by.id('calendar-approve'), 'calendar-list');

    await element(by.label('Next day')).tap();
    await waitFor(element(row()))
      .not.toExist()
      .withTimeout(BACKEND_UI_MS);
    await element(by.label('Previous day')).tap();
    await showRow();
    await expect(element(by.id('calendar-approve'))).not.toExist();
  });

  step('approves the booking from the calendar', async () => {
    await element(row()).tap();
    await scrollIntoView(by.id('calendar-approve'), 'calendar-list');
    await element(by.id('calendar-approve')).tap();
    // Only a pending booking offers Approve; the approved one stays on its day.
    await timed('approved', BACKEND_UI_MS, () =>
      waitFor(element(by.id('calendar-approve')))
        .not.toExist()
        .withTimeout(BACKEND_UI_MS),
    );
    await expect(element(row())).toExist();
    const { status } = await savedBooking(booking);
    if (status !== 'APPROVED') throw new Error(`The server has the booking as ${status}`);
  });
});

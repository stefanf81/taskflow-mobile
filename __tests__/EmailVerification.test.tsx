/**
 * The portal of an account that has not proven its e-mail address. The auth store, API client,
 * query cache and screens are real; only the network (MSW) and the secure storage are faked.
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { focusManager, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { server } from '../test/mocks/server';

jest.mock('expo-secure-store', () => {
  const memory = new Map<string, string>();
  return {
    setItemAsync: async (key: string, value: string) => {
      memory.set(key, value);
    },
    getItemAsync: async (key: string) => memory.get(key) ?? null,
    deleteItemAsync: async (key: string) => {
      memory.delete(key);
    },
  };
});
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));

import { CustomerPortalScreen } from '../src/features/customer/CustomerPortalScreen';
import { useAuthStore } from '../src/core/auth/useAuthStore';
import { queryClient } from '../src/query/queryClient';
import { storage } from '../src/utils/storage';

const HEADING = 'Confirm your email address';
const EMPTY_LIST = 'No Bookings Found';

/** What the fake server knows, and what it was asked. */
let verifiedOnServer: boolean;
let listCalls: number;
let meCalls: number;
let verifyBodies: unknown[];
let resendCalls: number;
let bearerTokens: (string | null)[];

const account = () => ({
  username: 'jane@example.com',
  role: 'ROLE_CUSTOMER',
  emailVerified: verifiedOnServer,
});

const problem = (status: number, detail: string) =>
  HttpResponse.json({ title: 'Error', status, detail }, { status });

async function signIn() {
  await act(async () => {
    await useAuthStore.getState().login({ username: 'jane@example.com', password: 'password123' });
  });
}

const openPortal = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <CustomerPortalScreen />
    </QueryClientProvider>,
  );

async function returnToApp() {
  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
}

async function submitCode(code: string) {
  await fireEvent.changeText(screen.getByTestId('verification-code-input'), code);
  await fireEvent.press(screen.getByTestId('verification-submit-btn'));
}

/** Serves the shop's defaults: the portal reads its time zone and cancellation window. */
const unavailableShop = http.get(
  '*/api/v1/appointments/public/shop',
  () => new HttpResponse(null, { status: 404 }),
);

describe('email verification in the customer portal', () => {
  beforeEach(async () => {
    await storage.clearSession();
    queryClient.clear();
    verifiedOnServer = false;
    listCalls = 0;
    meCalls = 0;
    resendCalls = 0;
    verifyBodies = [];
    bearerTokens = [];
    server.use(
      unavailableShop,
      http.post('*/api/v1/auth/mobile/login', () =>
        HttpResponse.json({
          accessToken: 'jane-jwt',
          tokenType: 'Bearer',
          expiresIn: 3600,
          ...account(),
        }),
      ),
      http.get('*/api/v1/auth/me', () => {
        meCalls++;
        return HttpResponse.json(account());
      }),
      http.get('*/api/v1/customer/appointments', () => {
        listCalls++;
        return verifiedOnServer
          ? HttpResponse.json({
              content: [],
              page: { number: 0, size: 10, totalElements: 0, totalPages: 0 },
            })
          : problem(403, 'Access Denied');
      }),
      http.post('*/api/v1/auth/verify-email', async ({ request }) => {
        bearerTokens.push(request.headers.get('Authorization'));
        const body = (await request.json()) as { code: string };
        verifyBodies.push(body);
        if (body.code !== '123456') return problem(400, 'The code is wrong or has expired.');
        verifiedOnServer = true;
        return new HttpResponse(null, { status: 204 });
      }),
      http.post('*/api/v1/auth/verify-email/resend', ({ request }) => {
        bearerTokens.push(request.headers.get('Authorization'));
        resendCalls++;
        return new HttpResponse(null, { status: 202 });
      }),
    );
  });

  afterEach(() => {
    focusManager.setFocused(undefined);
    queryClient.clear();
  });

  it('asks for the code instead of requesting bookings the server refuses', async () => {
    await signIn();
    await openPortal();
    expect(screen.getByText(HEADING)).toBeTruthy();
    // Does not claim a code was sent: an account from before the check never got one.
    expect(screen.getByText(/made with jane@example\.com, enter the 6-digit code.*No code yet/)).toBeTruthy();
    expect(screen.queryByText('My Bookings')).toBeNull();
    expect(listCalls).toBe(0);
    expect(meCalls).toBe(0);
  });

  it('loads the bookings once the code is accepted', async () => {
    await signIn();
    await openPortal();
    await submitCode('123456');
    expect(await screen.findByText(EMPTY_LIST)).toBeTruthy();
    expect(screen.queryByText(HEADING)).toBeNull();
    expect(bearerTokens).toEqual(['Bearer jane-jwt']);
    expect(listCalls).toBe(1);
  });

  it('shows why a code was refused and keeps asking', async () => {
    await signIn();
    await openPortal();
    await submitCode('000000');
    expect(await screen.findByText('The code is wrong or has expired.')).toBeTruthy();
    expect(screen.getByText(HEADING)).toBeTruthy();
    await submitCode('123456');
    expect(await screen.findByText(EMPTY_LIST)).toBeTruthy();
  });

  it('does not spend a guess on something that is not a 6-digit code', async () => {
    await signIn();
    await openPortal();
    await submitCode('12a');
    expect(await screen.findByText('Enter the 6-digit code from the email')).toBeTruthy();
    expect(verifyBodies).toEqual([]);
  });

  it('sends one request for a double tap', async () => {
    await signIn();
    await openPortal();
    await fireEvent.changeText(screen.getByTestId('verification-code-input'), '000000');
    const submit = screen.getByTestId('verification-submit-btn');
    await act(async () => {
      fireEvent.press(submit);
      fireEvent.press(submit);
    });
    expect(await screen.findByText('The code is wrong or has expired.')).toBeTruthy();
    expect(verifyBodies).toHaveLength(1);
  });

  it('requests a new code and says it replaces the old one', async () => {
    await signIn();
    await openPortal();
    await fireEvent.changeText(screen.getByTestId('verification-code-input'), '000000');
    await fireEvent.press(screen.getByTestId('verification-resend-btn'));
    expect(
      await screen.findByText('A new code is on its way. It replaces the previous one.'),
    ).toBeTruthy();
    expect(screen.getByTestId('verification-code-input').props.value).toBe('');
    expect(resendCalls).toBe(1);
  });

  it('shows the server’s reason when codes are requested too often', async () => {
    const reason = 'A code was sent less than a minute ago. Check your inbox, or try again shortly.';
    server.use(http.post('*/api/v1/auth/verify-email/resend', () => problem(429, reason)));
    await signIn();
    await openPortal();
    await fireEvent.press(screen.getByTestId('verification-resend-btn'));
    expect(await screen.findByText(reason)).toBeTruthy();
  });

  it('opens the bookings when a new code is requested for an address verified on the website', async () => {
    await signIn();
    await openPortal();
    verifiedOnServer = true;
    await fireEvent.press(screen.getByTestId('verification-resend-btn'));
    expect(await screen.findByText(EMPTY_LIST)).toBeTruthy();
  });

  it('notices on return to the app that the address was verified on the website', async () => {
    await signIn();
    await openPortal();
    verifiedOnServer = true;
    await returnToApp();
    expect(await screen.findByText(EMPTY_LIST)).toBeTruthy();
    expect(meCalls).toBe(1);
  });

  it('asks for the code when a running session starts getting 403', async () => {
    // Signed in while the backend did not ask for a code yet.
    verifiedOnServer = true;
    await signIn();
    verifiedOnServer = false;
    await openPortal();
    expect(await screen.findByText(HEADING)).toBeTruthy();
    expect(listCalls).toBe(1);
    await submitCode('123456');
    expect(await screen.findByText(EMPTY_LIST)).toBeTruthy();
  });

  it('does not loop when the server says verified but still refuses the bookings', async () => {
    server.use(
      http.get('*/api/v1/customer/appointments', () => {
        listCalls++;
        return problem(403, 'Access Denied');
      }),
    );
    verifiedOnServer = true;
    await signIn();
    await openPortal();
    await screen.findByText(HEADING);
    await returnToApp();
    await waitFor(() => expect(listCalls).toBe(2));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(listCalls).toBe(2);
    expect(meCalls).toBe(1);
    expect(screen.getByText(HEADING)).toBeTruthy();
  });

  it('keeps the typed code when the user returns from the mail app', async () => {
    await signIn();
    await openPortal();
    await fireEvent.changeText(screen.getByTestId('verification-code-input'), '1234');
    await returnToApp();
    await waitFor(() => expect(meCalls).toBe(1));
    expect(screen.getByTestId('verification-code-input').props.value).toBe('1234');
    expect(listCalls).toBe(0);
  });

  it('ends the session when the server rejects its token while verifying', async () => {
    server.use(
      http.post('*/api/v1/auth/verify-email', () => problem(401, 'Unauthorized')),
      http.post('*/api/v1/auth/mobile/refresh', () => problem(401, 'Unauthorized')),
    );
    await signIn();
    await openPortal();
    await submitCode('123456');
    await waitFor(() => expect(useAuthStore.getState().isAuthenticated).toBe(false));
    expect(useAuthStore.getState().emailVerified).toBe(false);
  });
});

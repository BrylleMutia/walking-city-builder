import { toBackendError } from './backend';
import { accountErrorMessage, expandErrorMessage } from './messages';

// The Supabase client isn't needed to test the error mapping.
jest.mock('../lib/supabase', () => ({ backendConfigured: true, supabase: {} }));

const authError = (code: string, message = '') => ({ name: 'AuthApiError', code, message, status: 400 });

describe('toBackendError (game RPCs)', () => {
  it("maps reset_progress's refusal of an email account to not_guest (#132)", () => {
    // What PostgREST sends for `raise exception 'not_guest'`.
    expect(toBackendError({ code: 'P0001', message: 'not_guest', details: null, hint: null }).reason).toBe('not_guest');
  });
});

describe('toBackendError (email sign-up)', () => {
  it('maps Supabase Auth error codes to reasons the UI explains', () => {
    expect(toBackendError(authError('email_exists')).reason).toBe('email_taken');
    expect(toBackendError(authError('email_address_invalid')).reason).toBe('email_invalid');
    expect(toBackendError(authError('over_email_send_rate_limit')).reason).toBe('too_many_emails');
    expect(toBackendError(authError('otp_expired', 'Token has expired or is invalid')).reason).toBe('code_invalid');
  });

  it('treats network failures as offline and anything else as unknown', () => {
    expect(toBackendError(new TypeError('Network request failed')).reason).toBe('offline');
    expect(toBackendError(authError('unexpected_failure')).reason).toBe('unknown');
  });

  it('maps a sign-in to an email without an account to no_account', () => {
    expect(toBackendError(authError('otp_disabled', 'Signups not allowed for otp')).reason).toBe('no_account');
    expect(toBackendError({ message: 'Signups not allowed for otp' }).reason).toBe('no_account');
  });

  it('has a player-facing message for every sign-up and sign-in reason', () => {
    for (const r of ['email_taken', 'email_invalid', 'too_many_emails', 'code_invalid', 'no_account', 'offline'] as const) {
      expect(accountErrorMessage(r)).not.toMatch(/something went wrong/i);
    }
  });
});

describe('toBackendError (city land)', () => {
  const pgError = (message: string) => ({ code: 'P0001', message });

  it('maps expand_city errors to reasons', () => {
    expect(toBackendError(pgError('max_size')).reason).toBe('max_size');
    expect(toBackendError(pgError('bad_side')).reason).toBe('bad_side');
    expect(toBackendError(pgError('insufficient_wood')).reason).toBe('insufficient_wood');
  });

  it('explains every way buying land can fail', () => {
    for (const r of ['offline', 'insufficient_wood', 'max_size', 'city_not_found'] as const) {
      expect(expandErrorMessage(r)).not.toMatch(/something went wrong/i);
    }
    expect(expandErrorMessage('offline')).toBe('Connect to the internet to expand.');
  });
});

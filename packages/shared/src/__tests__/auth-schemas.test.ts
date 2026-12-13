import {
  adminGoogleLoginSchema,
  adminLoginSchema,
  forgotPasswordSchema,
  initialPasswordSchema,
  otpRequestSchema,
  otpVerifySchema,
  ownerPhoneLinkRequestSchema,
  ownerPhoneLinkVerifySchema,
  resetPasswordSchema,
  staffLoginSchema,
} from '../schemas';

describe('otpRequestSchema', () => {
  it('accepts a valid E.164 phone number', () => {
    expect(otpRequestSchema.safeParse({ phone: '+919876543210' }).success).toBe(true);
  });

  it('rejects a phone number without a country code', () => {
    expect(otpRequestSchema.safeParse({ phone: '9876543210' }).success).toBe(false);
  });

  it('requires normalized international E.164 form and enforces its maximum length', () => {
    expect(otpRequestSchema.safeParse({ phone: ' +919876543210' }).success).toBe(false);
    expect(otpRequestSchema.safeParse({ phone: '+1234567' }).success).toBe(false);
    expect(otpRequestSchema.safeParse({ phone: `+1${'2'.repeat(15)}` }).success).toBe(false);
  });
});

describe('otpVerifySchema', () => {
  it('rejects a code that is not exactly 6 digits long', () => {
    expect(otpVerifySchema.safeParse({ phone: '+919876543210', code: '12345' }).success).toBe(false);
  });

  it('accepts a 6-character code', () => {
    expect(otpVerifySchema.safeParse({ phone: '+919876543210', code: '123456' }).success).toBe(true);
  });

  it('accepts only six ASCII decimal digits', () => {
    expect(otpVerifySchema.safeParse({ phone: '+919876543210', code: '１２３４５６' }).success).toBe(false);
    expect(otpVerifySchema.safeParse({ phone: '+919876543210', code: '12345a' }).success).toBe(false);
  });
});

describe('owner phone-link schemas', () => {
  it('reuses the strict phone and OTP contract for authenticated owner linking', () => {
    expect(ownerPhoneLinkRequestSchema.safeParse({ phone: '+919876543210' }).success).toBe(true);
    expect(ownerPhoneLinkVerifySchema.safeParse({ phone: '+919876543210', code: '123456' }).success).toBe(true);
    expect(ownerPhoneLinkVerifySchema.safeParse({ phone: '9876543210', code: '123456' }).success).toBe(false);
    expect(ownerPhoneLinkVerifySchema.safeParse({ phone: '+919876543210', code: '12345' }).success).toBe(false);
  });
});

describe('staffLoginSchema', () => {
  it('rejects a password shorter than 8 characters', () => {
    expect(staffLoginSchema.safeParse({ email: 'a@b.com', password: 'short' }).success).toBe(false);
  });

  it('rejects an invalid email', () => {
    expect(staffLoginSchema.safeParse({ email: 'not-an-email', password: 'longenough' }).success).toBe(false);
  });

  it('accepts a Shop ID as the login (owners without an email)', () => {
    expect(staffLoginSchema.safeParse({ email: 'BC-SHOP-000067', password: 'longenough' }).success).toBe(true);
    expect(staffLoginSchema.safeParse({ email: 'bc-shop-000067', password: 'longenough' }).success).toBe(true);
    expect(staffLoginSchema.safeParse({ email: 'BC-SHOP-67', password: 'longenough' }).success).toBe(false);
  });

  it('accepts a valid email/password pair', () => {
    expect(staffLoginSchema.safeParse({ email: 'owner@salon.com', password: 'longenough' }).success).toBe(true);
  });
});

describe('adminLoginSchema', () => {
  it('allows totpCode to be omitted (service layer distinguishes TOTP_REQUIRED)', () => {
    expect(adminLoginSchema.safeParse({ email: 'admin@barbercue.app', password: 'longenough' }).success).toBe(true);
  });

  it('rejects a totpCode that is not 6 digits', () => {
    expect(
      adminLoginSchema.safeParse({ email: 'admin@barbercue.app', password: 'longenough', totpCode: '12' }).success,
    ).toBe(false);
  });

  it('accepts a valid 6-digit totpCode', () => {
    expect(
      adminLoginSchema.safeParse({ email: 'admin@barbercue.app', password: 'longenough', totpCode: '123456' })
        .success,
    ).toBe(true);
  });
});

describe('adminGoogleLoginSchema', () => {
  it('accepts a credential before TOTP and validates TOTP when provided', () => {
    expect(adminGoogleLoginSchema.safeParse({ idToken: 'credential' }).success).toBe(true);
    expect(adminGoogleLoginSchema.safeParse({ idToken: 'credential', totpCode: '123456' }).success).toBe(true);
    expect(adminGoogleLoginSchema.safeParse({ idToken: 'credential', totpCode: '12' }).success).toBe(false);
  });
});

describe('forgotPasswordSchema / resetPasswordSchema', () => {
  it('requires a valid email for forgot-password', () => {
    expect(forgotPasswordSchema.safeParse({ email: 'nope' }).success).toBe(false);
  });

  it('requires both token and a valid new password for reset-password', () => {
    expect(resetPasswordSchema.safeParse({ token: '', newPassword: 'longenough', confirmPassword: 'longenough' }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ token: 'abc', newPassword: 'short', confirmPassword: 'short' }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ token: 'abc', newPassword: 'longenough', confirmPassword: 'different' }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ token: 'abc', newPassword: 'longenough', confirmPassword: 'longenough' }).success).toBe(true);
  });
});

describe('initialPasswordSchema', () => {
  it('enforces the password policy and confirmation match', () => {
    expect(initialPasswordSchema.safeParse({ password: 'longenough', confirmPassword: 'longenough' }).success).toBe(true);
    expect(initialPasswordSchema.safeParse({ password: 'longenough', confirmPassword: 'notthesame' }).success).toBe(false);
  });
});

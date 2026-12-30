import { describe, it, expect, beforeEach, vi } from 'vitest';
import { type ConfigService } from '@nestjs/config';
import { EmailService, accountSignInUrl, escapeHtml } from './email.service';

const mockSendMail = vi.fn().mockResolvedValue({ messageId: 'smtp-msg-777' });

vi.mock('nodemailer', () => {
  return {
    createTransport: vi.fn(() => ({
      sendMail: mockSendMail,
    })),
  };
});

describe('EmailService', () => {
  let emailService: EmailService;
  let configService: ConfigService;

  const mockConfigValues: Record<string, string | number | boolean> = {
    MAIL_FROM_EMAIL: 'support@sportexus.com',
    MAIL_FROM_NAME: 'Sportexus Test',
    NEXT_PUBLIC_APP_URL: 'https://sportexus.com',
  };

  beforeEach(() => {
    mockSendMail.mockClear();
    configService = {
      get: vi.fn((key: string) => mockConfigValues[key]),
    } as unknown as ConfigService;
  });

  describe('HTML Sanitization (XSS Prevention)', () => {
    it('escapes dangerous HTML special characters', () => {
      const malicious = '<script>alert("xss")</script>&"\'';
      const safe = escapeHtml(malicious);
      expect(safe).toBe('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;&amp;&quot;&#039;');
      expect(safe).not.toContain('<script>');
    });

    it('handles null, undefined, numbers, and empty strings safely', () => {
      expect(escapeHtml(null)).toBe('');
      expect(escapeHtml(undefined)).toBe('');
      expect(escapeHtml('')).toBe('');
      expect(escapeHtml(12345)).toBe('12345');
    });
  });

  describe('Provider Resolution & Dev Logger Mode', () => {
    it('defaults to dev provider when no third-party keys are supplied', () => {
      emailService = new EmailService(configService);
      const status = emailService.getEmailStatus();

      expect(status.activeProvider).toBe('dev');
      expect(status.resendConfigured).toBe(false);
      expect(status.smtpConfigured).toBe(false);
      expect(status.fromEmail).toBe('support@sportexus.com');
      expect(status.fromName).toBe('Sportexus Test');
    });

    it('logs email and stores it in the in-memory queue in dev mode', async () => {
      emailService = new EmailService(configService);

      const result = await emailService.sendEmailDetailed({
        to: 'coach@example.com',
        subject: 'Test Subject',
        html: '<p>Test Body</p>',
        text: 'Test Body',
      });

      expect(result.delivered).toBe(true);
      expect(result.status).toBe('DEV_LOGGED');
      expect(result.provider).toBe('dev');
      expect(result.messageId).toBeDefined();

      const sent = emailService.getSentEmails();
      expect(sent).toHaveLength(1);
      expect(sent[0]?.to).toBe('coach@example.com');
      expect(sent[0]?.subject).toBe('Test Subject');
    });

    it('honors max queue length circular buffer', async () => {
      emailService = new EmailService(configService);

      for (let i = 0; i < 110; i++) {
        await emailService.sendEmailDetailed({
          to: `user${i}@example.com`,
          subject: `Subject ${i}`,
          html: `<p>Message ${i}</p>`,
          text: `Message ${i}`,
          forceSend: true,
        });
      }

      const queue = emailService.getSentEmails();
      expect(queue.length).toBe(100);
      expect(queue[0]?.to).toBe('user109@example.com');
    });
  });

  describe('Idempotency & Duplicate Suppression', () => {
    it('suppresses immediate duplicate sends to the same recipient within idempotency window', async () => {
      emailService = new EmailService(configService);

      const firstResult = await emailService.sendEmailDetailed({
        to: 'user@academy.com',
        subject: 'Payment Confirmation',
        html: '<p>Thank you for your payment.</p>',
        text: 'Thank you for your payment.',
      });

      expect(firstResult.delivered).toBe(true);
      expect(firstResult.idempotentSkipped).toBeUndefined();

      // Second identical call
      const secondResult = await emailService.sendEmailDetailed({
        to: 'user@academy.com',
        subject: 'Payment Confirmation',
        html: '<p>Thank you for your payment.</p>',
        text: 'Thank you for your payment.',
      });

      expect(secondResult.delivered).toBe(true);
      expect(secondResult.idempotentSkipped).toBe(true);

      // Only one email should have been counted as dispatched
      expect(emailService.getEmailStatus().totalDispatched).toBe(1);
    });

    it('allows bypassing idempotency cache with forceSend flag', async () => {
      emailService = new EmailService(configService);

      await emailService.sendEmailDetailed({
        to: 'user@academy.com',
        subject: 'Forced Send',
        html: '<p>First</p>',
        text: 'First',
      });

      const secondResult = await emailService.sendEmailDetailed({
        to: 'user@academy.com',
        subject: 'Forced Send',
        html: '<p>First</p>',
        text: 'First',
        forceSend: true,
      });

      expect(secondResult.idempotentSkipped).toBeUndefined();
      expect(emailService.getEmailStatus().totalDispatched).toBe(2);
    });
  });

  describe('Gmail API Provider Selection', () => {
    const gmailValues = {
      GMAIL_CLIENT_ID: 'cid.apps.googleusercontent.com',
      GMAIL_CLIENT_SECRET: 'secret',
      GMAIL_REFRESH_TOKEN: 'refresh',
    };
    const serviceWith = (values: Record<string, string>) =>
      new EmailService({
        get: vi.fn((key: string) => ({ ...mockConfigValues, ...values })[key]),
      } as unknown as ConfigService);

    it('MAIL_PROVIDER=gmail with the three Gmail values sends through the Gmail API', async () => {
      global.fetch = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ access_token: 'at', expires_in: 3600 }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ id: 'gmail-msg-9' }),
        } as Response);

      emailService = serviceWith({
        ...gmailValues,
        MAIL_PROVIDER: 'gmail',
        SMTP_HOST: 'smtp.gmail.com',
      });
      expect(emailService.getEmailStatus()).toMatchObject({
        activeProvider: 'gmail',
        gmailConfigured: true,
      });

      const result = await emailService.sendEmailDetailed({
        to: 'someone@example.com',
        subject: 'Hello',
        html: '<p>Hi</p>',
        text: 'Hi',
      });
      expect(result).toMatchObject({
        delivered: true,
        status: 'SENT',
        provider: 'gmail',
        messageId: 'gmail-msg-9',
      });
    });

    it('is picked automatically when only the Gmail values are set', () => {
      expect(serviceWith(gmailValues).getEmailStatus().activeProvider).toBe('gmail');
    });

    it('a missing Gmail value never sends: e-mails are only logged', () => {
      const status = serviceWith({
        MAIL_PROVIDER: 'gmail',
        GMAIL_CLIENT_ID: 'cid',
      }).getEmailStatus();
      expect(status.gmailConfigured).toBe(false);
    });
  });

  describe('Brevo Provider Integration', () => {
    const brevoService = (extra: Record<string, string> = {}) => {
      const values: Record<string, string | number | boolean> = {
        ...mockConfigValues,
        BREVO_API_KEY: 'xkeysib-test-key',
        ...extra,
      };
      return new EmailService({
        get: vi.fn((key: string) => values[key]),
      } as unknown as ConfigService);
    };

    it('selects brevo when BREVO_API_KEY is configured and sends through its HTTPS API', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ messageId: '<brevo-msg-1@smtp-relay.mailin.fr>' }),
      } as Response);

      emailService = brevoService();
      const status = emailService.getEmailStatus();
      expect(status.activeProvider).toBe('brevo');
      expect(status.brevoConfigured).toBe(true);

      const result = await emailService.sendEmailDetailed({
        to: 'Invitee@Example.com',
        subject: 'Invitation',
        html: '<p>Hi</p>',
        text: 'Hi',
      });

      expect(result).toMatchObject({
        delivered: true,
        status: 'SENT',
        provider: 'brevo',
        messageId: '<brevo-msg-1@smtp-relay.mailin.fr>',
      });
      const [url, init] = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [
        string,
        { method: string; headers: Record<string, string>; signal: AbortSignal; body: string },
      ];
      expect(url).toBe('https://api.brevo.com/v3/smtp/email');
      expect(init.method).toBe('POST');
      expect(init.headers['api-key']).toBe('xkeysib-test-key');
      expect(init.signal).toBeInstanceOf(AbortSignal);
      expect(JSON.parse(init.body)).toEqual({
        sender: { name: 'Sportexus Test', email: 'support@sportexus.com' },
        to: [{ email: 'invitee@example.com' }],
        subject: 'Invitation',
        htmlContent: '<p>Hi</p>',
        textContent: 'Hi',
      });
    });

    it('MAIL_PROVIDER=brevo wins over SMTP settings left in place', () => {
      emailService = brevoService({ MAIL_PROVIDER: 'brevo', SMTP_HOST: 'smtp.gmail.com' });
      expect(emailService.getEmailStatus().activeProvider).toBe('brevo');
    });

    it('reports a failed delivery with the API error (an unverified sender, for example)', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        text: async () => '{"code":"invalid_parameter","message":"sender is not valid"}',
      } as Response);

      emailService = brevoService();
      const result = await emailService.sendEmailDetailed({
        to: 'someone@example.com',
        subject: 'Code',
        html: '<p>1</p>',
        text: '1',
      });

      expect(result.delivered).toBe(false);
      expect(result.status).toBe('FAILED');
      expect(result.error).toContain('Brevo API error (400)');
      expect(result.error).toContain('sender is not valid');
    });
  });

  describe('Resend Provider Integration', () => {
    it('selects resend when RESEND_API_KEY is configured and handles API dispatch', async () => {
      const resendConfig: Record<string, string> = {
        ...mockConfigValues,
        RESEND_API_KEY: 're_valid_test_key_12345',
      };
      const customConfig = {
        get: vi.fn((key: string) => resendConfig[key]),
      } as unknown as ConfigService;

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ id: 'resend-msg-999' }),
      } as Response);

      emailService = new EmailService(customConfig);
      expect(emailService.getEmailStatus().activeProvider).toBe('resend');

      const result = await emailService.sendEmailDetailed({
        to: 'guardian@sportexus.com',
        subject: 'Welcome to Academy',
        html: '<p>Hello!</p>',
        text: 'Hello!',
      });

      expect(result.delivered).toBe(true);
      expect(result.status).toBe('SENT');
      expect(result.provider).toBe('resend');
      expect(result.messageId).toBe('resend-msg-999');

      expect(global.fetch).toHaveBeenCalledWith(
        'https://api.resend.com/emails',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer re_valid_test_key_12345',
          }),
        }),
      );
    });

    it('retries transient network failures with exponential backoff', async () => {
      const resendConfig: Record<string, string> = {
        ...mockConfigValues,
        RESEND_API_KEY: 're_valid_test_key_12345',
      };
      const customConfig = {
        get: vi.fn((key: string) => resendConfig[key]),
      } as unknown as ConfigService;

      // Fail first attempt with 500, succeed on second attempt
      let attempts = 0;
      global.fetch = vi.fn().mockImplementation(async () => {
        attempts++;
        if (attempts === 1) {
          return {
            ok: false,
            status: 500,
            text: async () => 'Internal Server Error',
          } as Response;
        }
        return {
          ok: true,
          json: async () => ({ id: 'recovered-msg-123' }),
        } as Response;
      });

      emailService = new EmailService(customConfig);

      const result = await emailService.sendEmailDetailed({
        to: 'retry@sportexus.com',
        subject: 'Retry Test',
        html: '<p>Retry</p>',
        text: 'Retry',
      });

      expect(result.delivered).toBe(true);
      expect(result.messageId).toBe('recovered-msg-123');
      expect(attempts).toBe(2);
    });

    it('handles persistent provider failures gracefully without crashing', async () => {
      const resendConfig: Record<string, string> = {
        ...mockConfigValues,
        RESEND_API_KEY: 're_valid_test_key_12345',
      };
      const customConfig = {
        get: vi.fn((key: string) => resendConfig[key]),
      } as unknown as ConfigService;

      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        text: async () => 'Forbidden: Invalid API Key',
      } as Response);

      emailService = new EmailService(customConfig);

      const result = await emailService.sendEmailDetailed({
        to: 'fail@sportexus.com',
        subject: 'Fail Test',
        html: '<p>Fail</p>',
        text: 'Fail',
      });

      expect(result.delivered).toBe(false);
      expect(result.status).toBe('FAILED');
      expect(result.error).toContain('Forbidden');
      expect(emailService.getEmailStatus().totalFailed).toBe(1);
    });
  });

  describe('SMTP Provider Integration', () => {
    it('creates nodemailer transport and dispatches via SMTP when configured', async () => {
      const smtpConfig: Record<string, string | number> = {
        ...mockConfigValues,
        SMTP_HOST: 'smtp.mailgun.org',
        SMTP_PORT: 587,
        SMTP_USER: 'postmaster@sportexus.com',
        SMTP_PASS: 'secret_pass_123',
      };
      const customConfig = {
        get: vi.fn((key: string) => smtpConfig[key]),
      } as unknown as ConfigService;

      emailService = new EmailService(customConfig);
      expect(emailService.getEmailStatus().activeProvider).toBe('smtp');

      const result = await emailService.sendEmailDetailed({
        to: 'smtp-user@sportexus.com',
        subject: 'SMTP Dispatch Test',
        html: '<p>Via SMTP</p>',
        text: 'Via SMTP',
      });

      expect(result.delivered).toBe(true);
      expect(result.status).toBe('SENT');
      expect(result.provider).toBe('smtp');
      expect(result.messageId).toBe('smtp-msg-777');
      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'smtp-user@sportexus.com',
          subject: 'SMTP Dispatch Test',
        }),
      );
    });
  });

  describe('Bilingual Templates (Arabic / English)', () => {
    beforeEach(() => {
      emailService = new EmailService(configService);
    });

    it('weekly academy report: totals, branch table, comparison and a link to the full report', async () => {
      const metrics = (o: Record<string, number | null>) => ({
        activePlayers: 0,
        newPlayers: 0,
        plannedSessions: 0,
        cancelledSessions: 0,
        sessionsHeld: 0,
        present: 0,
        late: 0,
        absent: 0,
        excused: 0,
        unmarked: 0,
        attendanceRate: null,
        ...o,
      });
      await emailService.sendWeeklyAcademyReport({
        to: 'owner@academy.com',
        ownerName: 'كابتن مصطفى',
        academyName: 'أكاديمية النجوم',
        locale: 'ar',
        report: {
          period: 'week',
          from: '2026-12-05',
          to: '2026-12-11',
          previousFrom: '2026-11-28',
          previousTo: '2026-12-04',
          academy: {
            activeGroups: 2,
            current: metrics({
              sessionsHeld: 6,
              plannedSessions: 7,
              cancelledSessions: 1,
              attendanceRate: 85,
              activePlayers: 40,
              newPlayers: 3,
            }),
            previous: metrics({ sessionsHeld: 4, attendanceRate: 80, activePlayers: 37 }),
          },
          branches: [
            {
              branchId: 'b1',
              branchName: 'فرع <التجمع>',
              activeGroups: 2,
              current: metrics({
                sessionsHeld: 6,
                plannedSessions: 7,
                attendanceRate: 85,
                activePlayers: 40,
                newPlayers: 3,
              }),
              previous: metrics({}),
              groups: [],
            },
          ],
        },
      });
      const mail = emailService.getSentEmails()[0]!;
      expect(mail.subject).toContain('تقرير الأسبوع');
      // Signed numbers are isolated as LTR so Arabic text does not show "+5%" as "%5+".
      expect(mail.html).toContain('<span dir="ltr">+2</span> عن الأسبوع اللي فات');
      expect(mail.html).toContain('(<span dir="ltr">+5%</span> عن الأسبوع اللي فات)');
      expect(mail.html).toContain('<span dir="ltr">85%</span>');
      // Arabic e-mails carry the Arabic wordmark.
      expect(mail.html).toContain('>أكاديمية النجوم</div>'); // the academy leads its own e-mail
      expect(mail.html).not.toContain('ACADEMY PLATFORM');
      expect(mail.html).toContain('فرع &lt;التجمع&gt;');
      expect(mail.html).toContain('/reports?period=week&amp;date=2026-12-11');
    });

    it('1. sendAcademyApplicationReceived renders properly in Arabic and English', async () => {
      await emailService.sendAcademyApplicationReceived(
        'owner@academy.com',
        'الكابتن أحمد',
        'أكاديمية النجوم',
        'ar',
      );
      let sent = emailService.getSentEmails();
      expect(sent[0]?.subject).toContain('أكاديمية النجوم');
      expect(sent[0]?.html).toContain('dir="rtl"');
      expect(sent[0]?.html).toContain('أكاديمية النجوم');

      await emailService.sendAcademyApplicationReceived(
        'owner@academy.com',
        'Coach Ahmed',
        'Stars Academy',
        'en',
      );
      sent = emailService.getSentEmails();
      expect(sent[0]?.subject).toContain('Stars Academy');
      expect(sent[0]?.html).toContain('dir="ltr"');
      expect(sent[0]?.html).toContain('Application Received');
    });

    it('2. sendAcademyApproved renders activation URL and dashboard button', async () => {
      await emailService.sendAcademyApproved(
        'owner@academy.com',
        'أحمد',
        'أكاديمية الفرسان',
        'https://sportexus.com/dashboard',
        'ar',
      );
      const sent = emailService.getSentEmails();
      expect(sent[0]?.subject).toContain('تهانينا!');
      expect(sent[0]?.html).toContain('https://sportexus.com/dashboard');
      expect(sent[0]?.html).toContain('الدخول إلى لوحة التحكم');
      expect(sent[0]?.html).not.toContain('ملاحظات المراجعة');
    });

    it("2b. sendAcademyApproved shows the reviewer's notes, escaped, in the e-mail and its text", async () => {
      await emailService.sendAcademyApproved(
        'owner@academy.com',
        'Ahmed',
        'Knights Academy',
        'https://sportexus.com/login',
        'en',
        'Welcome! Upload your <b>logo</b> first.',
      );
      const sent = emailService.getSentEmails();
      expect(sent[0]?.html).toContain('Review notes');
      expect(sent[0]?.html).toContain('Upload your &lt;b&gt;logo&lt;/b&gt; first.');
      expect(sent[0]?.text).toContain('Review notes: Welcome! Upload your <b>logo</b> first.');
    });

    it('4b. sendAcademyMoreInfoRequested has a button to the reply page when a link is given', async () => {
      await emailService.sendAcademyMoreInfoRequested(
        'owner@academy.com',
        'Ahmed',
        'Knights Academy',
        'Send the commercial register',
        'en',
        'https://sportexus.example/application-reply?token=abc',
      );
      const [mail] = emailService.getSentEmails();
      expect(mail?.html).toContain('Answer the request');
      expect(mail?.html).toContain('https://sportexus.example/application-reply?token=abc');
      expect(mail?.html).not.toContain('reply to this email');
      expect(mail?.text).toContain('https://sportexus.example/application-reply?token=abc');
    });

    it("follows the reader's device theme: light and dark colour schemes", async () => {
      await emailService.sendAcademyApproved('o@a.com', 'A', 'B', 'https://x.test/login', 'en');
      const html = emailService.getSentEmails()[0]?.html ?? '';
      expect(html).toContain('<meta name="color-scheme" content="light dark">');
      expect(html).not.toContain('light only');
      expect(html).toContain('@media (prefers-color-scheme: dark)');
      // the shell carries the classes the dark rules target
      for (const cls of ['sx-page', 'sx-card', 'sx-text', 'sx-foot', 'sx-strong']) {
        expect(html).toContain(`class="${cls}"`);
      }
    });

    it('3. sendAcademyRejected renders constructive review feedback', async () => {
      await emailService.sendAcademyRejected(
        'applicant@example.com',
        'سعيد',
        'أكاديمية المستقبل',
        'يرجى إرفاق السجل التجاري ورخصة الاتحاد',
        'ar',
      );
      const sent = emailService.getSentEmails();
      expect(sent[0]?.subject).toContain('تحديث بخصوص طلب تسجيل أكاديمية');
      expect(sent[0]?.html).toContain('يرجى إرفاق السجل التجاري ورخصة الاتحاد');
    });

    it('4. sendAcademyMoreInfoRequested renders clarification request', async () => {
      await emailService.sendAcademyMoreInfoRequested(
        'applicant@example.com',
        'سعيد',
        'أكاديمية المستقبل',
        'يرجى توضيح بيانات الفروع والملاعب',
        'ar',
      );
      const sent = emailService.getSentEmails();
      expect(sent[0]?.subject).toContain('مطلوب معلومات إضافية');
      expect(sent[0]?.html).toContain('يرجى توضيح بيانات الفروع والملاعب');
    });

    it('5. sendPasswordReset renders 5-minute OTP expiration notice and action link', async () => {
      await emailService.sendPasswordReset(
        'user@example.com',
        'خالد',
        'https://sportexus.com/reset-password?token=secret123',
        'ar',
        '123456',
      );
      const sent = emailService.getSentEmails();
      expect(sent[0]?.subject).toContain('إعادة تعيين كلمة المرور');
      expect(sent[0]?.html).toContain('5 دقائق');
      expect(sent[0]?.html).toContain('https://sportexus.com/reset-password?token=secret123');
    });

    it('6. sendPasswordChangedNotification delivers security alert with IP & timestamp', async () => {
      await emailService.sendPasswordChangedNotification(
        'user@example.com',
        'خالد',
        {
          ipAddress: '197.35.12.88',
          userAgent: 'Mozilla/5.0 Chrome',
          changedAt: new Date('2026-10-29T05:00:00Z'),
        },
        'ar',
      );
      const sent = emailService.getSentEmails();
      expect(sent[0]?.subject).toContain('تنبيه أمان: تم تغيير كلمة مرور حسابك');
      expect(sent[0]?.html).toContain('197.35.12.88');
      expect(sent[0]?.html).toContain('تنبيه أمان الحساب');
    });

    it('7. sendEmailVerification renders activation link', async () => {
      await emailService.sendEmailVerification(
        'user@example.com',
        'طارق',
        'https://sportexus.com/verify?token=verify999',
        'ar',
      );
      const sent = emailService.getSentEmails();
      expect(sent[0]?.subject).toContain('تأكيد البريد الإلكتروني');
      expect(sent[0]?.html).toContain('https://sportexus.com/verify?token=verify999');
    });

    it('8. sendPlatformAdminInvite renders correct platform roles', async () => {
      await emailService.sendPlatformAdminInvite(
        'super@sportexus.com',
        'عمر',
        'PLATFORM_CO_OWNER',
        'https://sportexus.com/platform/activate',
        true,
        'ar',
      );
      const sent = emailService.getSentEmails();
      expect(sent[0]?.subject).toContain('مالك مشارك للمنصة');
      expect(sent[0]?.html).toContain('تفعيل الحساب وتعيين كلمة المرور');
    });

    it('9. sendStaffInvite renders role and branch information', async () => {
      await emailService.sendStaffInvite({
        to: 'coach@academy.com',
        recipientName: 'كابتن محمود',
        academyName: 'أكاديمية الأبطال',
        role: 'COACH',
        activationUrl: 'https://sportexus.com/staff/activate?token=invite777',
        branchName: 'فرع المروج',
        invitedByName: 'المدير التنفيذي',
        locale: 'ar',
      });
      const sent = emailService.getSentEmails();
      expect(sent[0]?.subject).toContain('دعوة للانضمام إلى فريق عمل');
      expect(sent[0]?.html).toContain('فرع المروج');
      expect(sent[0]?.html).toContain('مدرب رياضي (Coach)');
      expect(sent[0]?.html).toContain('7 أيام');
    });

    it('10. sendPlayerEnrollmentWelcome renders player and branch enrollment details', async () => {
      await emailService.sendPlayerEnrollmentWelcome({
        to: 'guardian@gmail.com',
        guardianName: 'أبو فهد',
        playerName: 'فهد العتيبي',
        academyName: 'أكاديمية النخبة',
        branchName: 'فرع الروضة',
        sport: 'FOOTBALL',
        locale: 'ar',
      });
      const sent = emailService.getSentEmails();
      expect(sent[0]?.subject).toContain('فهد العتيبي');
      expect(sent[0]?.html).toContain('فرع الروضة');
      expect(sent[0]?.html).toContain('FOOTBALL');
      expect(sent[0]?.html).toContain('بوابة ولي الأمر');
    });

    it('11. sendPaymentReceipt renders formal financial receipt', async () => {
      await emailService.sendPaymentReceipt({
        to: 'parent@gmail.com',
        recipientName: 'أم ياسين',
        academyName: 'أكاديمية السباحة الذهبية',
        receiptNumber: 'REC-2026-4481',
        amount: 850,
        currency: 'SAR',
        paymentMethod: 'CREDIT_CARD',
        description: 'اشتراك تدريب شهري',
        date: new Date('2026-10-29'),
        locale: 'ar',
      });
      const sent = emailService.getSentEmails();
      expect(sent[0]?.subject).toContain('REC-2026-4481');
      expect(sent[0]?.html).toContain('850.00 SAR');
      expect(sent[0]?.html).toContain('CREDIT_CARD');
      expect(sent[0]?.html).toContain('إيصال سداد إلكتروني');
    });

    it('12. sendSubscriptionAlert renders subscription expiration or past-due warning', async () => {
      await emailService.sendSubscriptionAlert({
        to: 'owner@academy.com',
        ownerName: 'عبدالرحمن',
        academyName: 'أكاديمية الجيل',
        planName: 'الباقة المتقدمة (Pro)',
        expiresAt: new Date('2026-11-15'),
        renewalUrl: 'https://sportexus.com/dashboard/billing',
        status: 'EXPIRING_SOON',
        locale: 'ar',
      });
      const sent = emailService.getSentEmails();
      expect(sent[0]?.subject).toContain('تذكير بتجديد اشتراك باقة');
      expect(sent[0]?.html).toContain('الباقة المتقدمة (Pro)');
      expect(sent[0]?.html).toContain('تجديد الاشتراك الآن');
    });
  });

  describe('Observability & Operational Status', () => {
    it('returns system status and clears emails when requested', async () => {
      emailService = new EmailService(configService);
      await emailService.sendEmailDetailed({
        to: 'test@example.com',
        subject: 'Status Check',
        html: '<p>Body</p>',
        text: 'Body',
      });

      const status = emailService.getEmailStatus();
      expect(status.queueLength).toBe(1);
      expect(status.totalDispatched).toBe(1);
      expect(status.totalFailed).toBe(0);
      expect(status.uptimeSeconds).toBeGreaterThanOrEqual(0);

      emailService.clearSentEmails();
      expect(emailService.getSentEmails()).toHaveLength(0);
    });
  });

  describe('URL masking in logs (K1)', () => {
    const mask = (url: string) =>
      (
        new EmailService(configService) as unknown as { maskSensitiveUrl(u: string): string }
      ).maskSensitiveUrl(url);

    it('never logs reset tokens, whether in the query string or the URL fragment', () => {
      const link = 'a'.repeat(64);
      expect(mask(`https://app.test/reset-password#token=${link}&email=u%40x.com`)).toBe(
        'https://app.test/reset-password#token=***&email=u%40x.com',
      );
      expect(mask(`https://app.test/reset-password?token=${link}`)).toBe(
        'https://app.test/reset-password?token=***',
      );
      expect(mask('https://app.test/x?code=123456&otp=654321#secret=s')).not.toMatch(
        /123456|654321|=s$/,
      );
    });
  });

  describe('Join request e-mails (owner request 2026-11-22)', () => {
    it('confirms a received request to the applicant, in the academy name', async () => {
      emailService = new EmailService(configService);
      await emailService.sendJoinRequestReceived({
        to: 'parent@example.com',
        applicantName: 'Guardian <b>X</b>',
        playerName: 'Child',
        academyName: 'Academy A',
        requesterType: 'GUARDIAN',
      });
      const [mail] = emailService.getSentEmails();
      expect(mail?.subject).toBe('Join request received: Academy A');
      expect(mail?.html).not.toContain('>Sport</span>');
      expect(mail?.html).toContain('dir="ltr"');
      expect(mail?.html).toContain('Guardian &lt;b&gt;X&lt;/b&gt;'); // escaped
      // The light design is inline (mail clients may drop <style>); the only <style> block is the optional dark mode.
      const styleBlocks = mail?.html.match(/<style>[\s\S]*?<\/style>/g) ?? [];
      expect(styleBlocks).toHaveLength(1);
      expect(styleBlocks[0]).toContain('@media (prefers-color-scheme: dark)');
    });

    it.each([
      ['APPROVED', 'approved your join request', true],
      ['REJECTED', 'did not approve', false],
      ['MORE_INFO_REQUESTED', 'needs more information', false],
    ] as const)('%s decision e-mail', async (status, phrase, hasLoginButton) => {
      emailService = new EmailService(configService);
      await emailService.sendJoinRequestDecision({
        to: 'player@example.com',
        playerName: 'Player One',
        academyName: 'Academy A',
        status,
        requesterType: 'PLAYER',
        notes: 'Bring a medical form',
      });
      const [mail] = emailService.getSentEmails();
      expect(mail?.html).toContain(phrase);
      expect(mail?.html.includes('https://sportexus.com/login')).toBe(hasLoginButton);
      expect(mail?.text).toContain('Academy A');
    });
  });

  describe("An academy's own e-mails (owner request 2026-12-30)", () => {
    const send = async (academyName: string, brand?: Record<string, string | null>) => {
      emailService = new EmailService(configService);
      const dispatch = vi.spyOn(emailService, 'sendEmailDetailed');
      await emailService.sendJoinRequestReceived({
        to: 'parent@example.com',
        applicantName: 'Parent',
        playerName: 'Child',
        academyName,
        brand,
        requesterType: 'GUARDIAN',
      });
      return dispatch.mock.calls[0]![0];
    };

    it('carry its logo (full address), name, colour and sender name', async () => {
      const mail = await send('Stars <b>Academy</b>', {
        logoUrl: '/v1/academy-logos/logo-1',
        brandColor: '#c8102e',
      });
      expect(mail.html).toContain('src="https://sportexus.com/v1/academy-logos/logo-1"');
      expect(mail.html).toContain('Stars &lt;b&gt;Academy&lt;/b&gt;');
      expect(mail.html).not.toContain('<b>Academy');
      expect(mail.html).toContain('background:#c8102e');
      expect(mail.html).not.toContain('linear-gradient(90deg,#0A3BFF');
      expect(mail.html).toContain('sent through Sportexus');
      expect(mail.fromName).toBe('Stars b Academy /b via Sportexus');
    });

    it('show the name alone without a logo, and never a link that is not an image address', async () => {
      expect((await send('Stars')).html).not.toContain('<img');
      expect((await send('Stars', { logoUrl: 'javascript:alert(1)' })).html).not.toContain('<img');
    });

    it('cannot add mail headers through the academy name', async () => {
      const mail = await send('Stars\r\nBcc: x@evil.test');
      expect(mail.fromName).toBe('Stars Bcc: x@evil.test via Sportexus');
    });

    it('account e-mails stay from the platform', async () => {
      emailService = new EmailService(configService);
      await emailService.sendAcademyRejected('owner@example.com', 'Owner', 'Academy A');
      expect(emailService.getSentEmails()[0]?.html).toContain('>Sport</span>');
    });
  });

  describe('E-mail language (owner decision 2026-11-22: English)', () => {
    it('is English by default and Arabic only when MAIL_LOCALE=ar', async () => {
      emailService = new EmailService(configService);
      await emailService.sendAcademyRejected('owner@example.com', 'Owner', 'Academy A');
      expect(emailService.getSentEmails()[0]?.subject).toContain('Update on Academy Application');

      const arabic = new EmailService({
        get: (key: string) => (key === 'MAIL_LOCALE' ? 'ar' : mockConfigValues[key]),
      } as unknown as ConfigService);
      await arabic.sendAcademyRejected('owner@example.com', 'Owner', 'Academy A');
      expect(arabic.getSentEmails()[0]?.subject).toContain('تحديث بخصوص طلب تسجيل أكاديمية');
    });
  });
  describe('Account created with a first password (owner decision 2026-11-28)', () => {
    it('builds the sign-in link with the address and password in the URL fragment', () => {
      const url = accountSignInUrl('https://app.example.com/', 'a+b@example.com', 'P@ss&#=1');
      expect(url.startsWith('https://app.example.com/login#')).toBe(true);
      const params = new URLSearchParams(url.split('#')[1]);
      expect(params.get('email')).toBe('a+b@example.com');
      expect(params.get('password')).toBe('P@ss&#=1');
    });

    it('shows the details, links the button to the sign-in page, and never keeps the body', async () => {
      emailService = new EmailService(configService);
      const dispatch = vi.spyOn(emailService, 'sendEmailDetailed');

      const result = await emailService.sendAccountCreated({
        to: 'Coach@Example.com',
        name: 'Coach <b>One</b>',
        password: 'Temp#Pass123',
        role: 'COACH',
        academyName: 'Stars',
        locale: 'ar',
      });

      expect(result.delivered).toBe(true);
      const sent = dispatch.mock.calls[0]![0];
      expect(sent.to).toBe('coach@example.com');
      expect(sent.sensitive).toBe(true);
      expect(sent.html).toContain('Temp#Pass123');
      expect(sent.html).toContain('coach@example.com');
      expect(sent.html).toContain(
        'href="https://sportexus.com/login#email=coach%40example.com&amp;password=Temp%23Pass123"',
      );
      expect(sent.html).toContain('Coach &lt;b&gt;One&lt;/b&gt;');
      expect(sent.text).toContain('https://sportexus.com/login');
      expect(sent.text).not.toContain('#email=');

      const kept = emailService.getSentEmails()[0]!;
      expect(kept.html).toBe('[redacted]');
      expect(kept.text).toBe('[redacted]');
      expect(kept.actionUrl).toBeUndefined();
    });
  });
});

import { describe, expect, it } from 'vitest';
import { localizeNotification } from './notification-text';
import { atRiskNotification } from './reports';

describe('localizeNotification', () => {
  it('keeps English as stored', () => {
    const n = {
      title: 'Training cancelled',
      body: 'U14: the session on 2026-12-01 (18:00-19:30) is cancelled.',
    };
    expect(localizeNotification(n, 'en')).toBe(n);
  });

  it('translates timetable changes with their dates, times and reason', () => {
    expect(
      localizeNotification(
        {
          title: 'Training cancelled',
          body: 'U14 Elite: the session on 2026-12-01 (18:00-19:30) is cancelled. Reason: Rain',
        },
        'ar',
      ),
    ).toEqual({
      title: 'إلغاء حصة تدريبية',
      body: 'U14 Elite: تم إلغاء حصة 2026-12-01 (18:00-19:30). السبب: Rain',
    });
    expect(
      localizeNotification(
        {
          title: 'Weekly training time changed',
          body: 'U14: training moves from Monday 18:00-19:30 to Tuesday 18:30-20:00, every week.',
        },
        'ar',
      ).body,
    ).toBe('U14: تم نقل التمرين من الإثنين 18:00-19:30 إلى الثلاثاء 18:30-20:00، كل أسبوع.');
  });

  it('translates join requests and academy applications', () => {
    expect(
      localizeNotification(
        {
          title: 'New Player Join Request',
          body: '"Omar Ali" submitted a join request for review (by guardian Ali).',
        },
        'ar',
      ),
    ).toEqual({
      title: 'طلب انضمام لاعب جديد',
      body: 'طلب انضمام جديد لـ"Omar Ali" للمراجعة (من ولي الأمر Ali).',
    });
    expect(
      localizeNotification(
        {
          title: 'Academy Application Update',
          body: 'Your application for "Stars" was reviewed: Missing papers',
        },
        'ar',
      ).body,
    ).toBe('تمت مراجعة طلب "Stars": Missing papers');
  });

  it('shows unknown texts as stored', () => {
    expect(localizeNotification({ title: 'Something new', body: 'Hello' }, 'ar')).toEqual({
      title: 'Something new',
      body: 'Hello',
    });
  });
});

describe('reviewed application notice (owner decision 2026-11-29)', () => {
  it('says in Arabic who reviewed which application', () => {
    expect(
      localizeNotification(
        {
          title: 'Academy application reviewed',
          body: '"Elite Padel Club" was approved by Ms AM.',
        },
        'ar',
      ),
    ).toEqual({ title: 'تمت مراجعة طلب أكاديمية', body: 'Ms AM اعتمد طلب «Elite Padel Club».' });
    expect(
      localizeNotification(
        {
          title: 'Academy application reviewed',
          body: '"X" was sent back for more details by Mona.',
        },
        'ar',
      ).body,
    ).toBe('Mona طلب تفاصيل أكتر في طلب «X».');
  });
  it('translates attendance change requests and decisions (owner decision 2026-12-28)', () => {
    expect(
      localizeNotification(
        {
          title: 'Attendance change request',
          body: 'Coach Hassan asks to change Omar Ali to PRESENT in U12 (2026-12-28).',
        },
        'ar',
      ),
    ).toEqual({
      title: 'طلب تعديل حضور',
      body: 'Coach Hassan بيطلب تعديل Omar Ali إلى حاضر في U12 (2026-12-28).',
    });
    expect(
      localizeNotification(
        {
          title: 'Attendance change rejected',
          body: 'Omar Ali in U12 (2026-12-28): LATE. Note: no',
        },
        'ar',
      ),
    ).toEqual({
      title: 'اترفض تعديل الحضور',
      body: 'Omar Ali في U12 (2026-12-28): متأخر. ملاحظة: no',
    });
  });

  it('shows the weekly list of players who may leave in Arabic', () => {
    const body = (names: string[]) => localizeNotification(atRiskNotification(names), 'ar');
    expect(body(['Ali St. John'])).toEqual({
      title: 'مين هيسيبنا؟',
      body: 'لاعب واحد ممكن يسيب الأكاديمية: Ali St. John. كلّم أهله الأسبوع ده.',
    });
    expect(body(['Ali', 'Omar', 'Mona', 'Sara', 'Hany']).body).toBe(
      '5 لاعيبة ممكن يسيبوا الأكاديمية: Ali، Omar، Mona و2 كمان. كلّم أهاليهم الأسبوع ده.',
    );
  });
});

describe('an account added by the platform', () => {
  it('reads in Arabic', () => {
    expect(
      localizeNotification(
        {
          title: 'Invited to Stars',
          body: 'You have been added to Stars with the role of COACH.',
        },
        'ar',
      ),
    ).toEqual({ title: 'اتضفت في Stars', body: 'اتضفت في Stars بصفة مدرب.' });
  });

  it('translates an account linked by a membership code', () => {
    const title = 'Account linked by membership code';
    const body = '"Ali Hassan" signed up with the membership code of "Omar Ali" (guardian).';
    expect(localizeNotification({ title, body }, 'ar')).toEqual({
      title: 'حساب جديد بكود العضوية',
      body: '"Ali Hassan" عمل حساب بكود العضوية، واتربط كولي أمر "Omar Ali".',
    });
  });
});

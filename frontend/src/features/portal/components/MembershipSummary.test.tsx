import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MembershipSummary } from './MembershipSummary';

describe('MembershipSummary (owner decision 2026-11-28)', () => {
  it('shows the academy, branch, every group and its coach', () => {
    const html = renderToStaticMarkup(
      <MembershipSummary
        academyName="أكاديمية النجوم"
        branchName="فرع التجمع"
        groups={[
          { id: 'g1', name: 'ناشئين 2014', headCoachName: 'كابتن عمر', branchName: 'فرع التجمع' },
          { id: 'g2', name: 'حراس المرمى', branchName: 'فرع التجمع' },
        ]}
        locale="ar"
      />,
    );
    for (const text of [
      'أكاديمية النجوم',
      'فرع التجمع',
      'ناشئين 2014',
      'كابتن عمر',
      'حراس المرمى',
    ]) {
      expect(html).toContain(text);
    }
  });

  it('says what is missing instead of inventing a branch or a group', () => {
    const html = renderToStaticMarkup(<MembershipSummary academyName="Stars" locale="ar" />);
    expect(html).toContain('لسه مش في مجموعة');
    expect(html).toContain('لسه مش متحدد');
    expect(html).not.toContain('الفرع الرئيسي');
    expect(html).not.toContain('فريق البراعم');
  });
});

'use client';

import React from 'react';

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export interface PageHeaderProps {
  title: string;
  description?: string;
  /**
   * Breadcrumbs are displayed exclusively in the top navigation bar (Topbar)
   * to maintain a clean layout without duplicate breadcrumb trails.
   */
  breadcrumbs?: BreadcrumbItem[];
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }> | React.ReactNode;
  children?: React.ReactNode;
}

export function PageHeader({
  title,
  description,
  breadcrumbs: _breadcrumbs,
  badge,
  actions,
  icon: Icon,
  children,
}: PageHeaderProps) {
  const renderIcon = () => {
    if (!Icon) return null;
    if (React.isValidElement(Icon)) return Icon;
    const IconComponent = Icon as React.ComponentType<{ className?: string }>;
    return (
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-(--accent-primary)/10 text-(--accent-primary) sm:h-12 sm:w-12">
        <IconComponent className="h-5 w-5 sm:h-6 sm:w-6" />
      </div>
    );
  };
  return (
    <div className="flex flex-col gap-4 border-b border-(--border-subtle) pb-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3 sm:items-center sm:gap-4">
        {renderIcon()}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h1 className="text-xl font-extrabold tracking-tight text-(--text-main) sm:text-2xl">
              {title}
            </h1>
            {badge}
          </div>
          {description && (
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-(--text-muted) sm:text-sm">
              {description}
            </p>
          )}
        </div>
      </div>

      {(actions || children) && (
        <div className="flex shrink-0 flex-wrap items-center gap-2.5 max-sm:*:grow max-sm:*:justify-center">
          {actions}
          {children}
        </div>
      )}
    </div>
  );
}

export default PageHeader;

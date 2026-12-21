import type { ReactNode } from 'react';
import { cn } from '@/utils/misc';

interface PageHeaderProps {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  meta?: ReactNode;
  className?: string;
}

export function PageHeader({ eyebrow, title, description, actions, meta, className }: PageHeaderProps) {
  return (
    <header className={cn('page-head', className)}>
      <div className="page-head__main">
        {eyebrow ? (
          <div className="eyebrow">
            <span className="eyebrow__mark" aria-hidden="true" />
            <span>{eyebrow}</span>
          </div>
        ) : null}
        <h1 className="page-head__title">{title}</h1>
        {description ? <p className="page-head__desc">{description}</p> : null}
        {meta ? <div className="page-head__meta">{meta}</div> : null}
      </div>
      {actions ? <div className="page-head__actions">{actions}</div> : null}
    </header>
  );
}

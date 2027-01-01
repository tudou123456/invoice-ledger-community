import type { ReactNode } from 'react';
import { Card } from 'antd';
import type { CardProps } from 'antd';

interface SectionCardProps {
  title?: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
  className?: string;
  noPadding?: boolean;
  styles?: CardProps['styles'];
}

export function SectionCard({
  title,
  extra,
  children,
  className,
  noPadding,
  styles,
}: SectionCardProps) {
  return (
    <Card
      className={`section-card ${className ?? ''}`.trim()}
      title={title}
      extra={extra}
      styles={styles ?? (noPadding ? { body: { padding: 0 } } : undefined)}
    >
      {children}
    </Card>
  );
}

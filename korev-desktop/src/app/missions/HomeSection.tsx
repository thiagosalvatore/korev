import { useId, type ReactNode } from 'react';

export function HomeSection({
  title,
  count = 0,
  link,
  children,
}: {
  title: string;
  count?: number;
  link?: { label: string; open(): void };
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId}>
      <div className="mb-1 flex items-baseline gap-2">
        <h2 id={titleId} className="m-0 text-sm font-semibold text-fg-1">
          {title}
        </h2>
        {count ? <span className="text-xs text-fg-3">{count}</span> : null}
        {link ? (
          <button
            type="button"
            className="ml-auto cursor-pointer border-0 bg-transparent p-0 text-xs text-accent-text hover:underline"
            onClick={link.open}
          >
            {link.label}
          </button>
        ) : null}
      </div>
      {children}
    </section>
  );
}

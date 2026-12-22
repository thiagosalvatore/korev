import { useEffect, useState } from 'react';
import { cn } from '../design-system';
import { repoInitials } from '../shared/format';
import type { Repo } from '../shared/model';
import { api } from './bridge';

const repoIcons = new Map<string, Promise<string | null>>();

function repoIcon(repoId: string): Promise<string | null> {
  const cached = repoIcons.get(repoId);
  if (cached) return cached;
  const icon = api.repoIcon(repoId).catch(() => null);
  repoIcons.set(repoId, icon);
  return icon;
}

const AVATAR_SIZES = { md: 'size-5 text-2xs', sm: 'size-4 text-[9px]' };

export function RepoAvatar({
  repo,
  size = 'md',
}: {
  repo: Repo;
  size?: keyof typeof AVATAR_SIZES;
}) {
  const [icon, setIcon] = useState<string | null>(null);
  useEffect(() => {
    void repoIcon(repo.id).then(setIcon);
  }, [repo.id]);
  if (icon) {
    return (
      <img
        src={icon}
        alt=""
        className={cn(
          AVATAR_SIZES[size],
          'flex-none rounded-xs object-contain',
        )}
        onError={() => setIcon(null)}
      />
    );
  }
  return (
    <span
      className={cn(
        AVATAR_SIZES[size],
        'flex flex-none items-center justify-center rounded-xs bg-accent-subtle font-mono font-semibold text-accent-text uppercase',
      )}
    >
      {repoInitials(repo.name)}
    </span>
  );
}

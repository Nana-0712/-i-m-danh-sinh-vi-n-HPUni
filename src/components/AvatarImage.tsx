/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { normalizeAvatarUrl, extractGoogleDriveFileId } from '../lib/imageUrl.ts';

interface AvatarImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  fallback: React.ReactNode;
  onStatusChange?: (status: 'empty' | 'loading' | 'loaded' | 'error') => void;
}

export default function AvatarImage({
  src,
  alt,
  className = '',
  fallback,
  onStatusChange,
}: AvatarImageProps) {
  const normalized = normalizeAvatarUrl(src);
  const driveId = extractGoogleDriveFileId(normalized);
  const [useDriveFallback, setUseDriveFallback] = useState(false);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setUseDriveFallback(false);
    setHasError(false);
    if (!normalized) {
      onStatusChange?.(src && src.trim() ? 'error' : 'empty');
    } else {
      onStatusChange?.('loading');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalized, src]);

  if (!normalized || hasError) {
    return <>{fallback}</>;
  }

  const resolvedSrc =
    useDriveFallback && driveId
      ? `https://drive.google.com/thumbnail?id=${driveId}&sz=w800`
      : normalized;

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      className={className}
      onLoad={() => {
        setHasError(false);
        onStatusChange?.('loaded');
      }}
      onError={() => {
        if (!useDriveFallback && driveId) {
          setUseDriveFallback(true);
          return;
        }
        setHasError(true);
        onStatusChange?.('error');
      }}
    />
  );
}

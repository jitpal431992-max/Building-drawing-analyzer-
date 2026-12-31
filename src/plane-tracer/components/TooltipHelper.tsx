import React, { useEffect, useRef, useState } from 'react';

interface TooltipState {
  text: string;
  shortcut?: string;
  rect: DOMRect;
  placement: 'top' | 'bottom' | 'right' | 'left';
}

function getButtonTooltipInfo(btn: HTMLElement): { text: string; shortcut?: string } | null {
  const explicit = btn.getAttribute('data-tooltip')?.trim();
  const nativeTitle =
    btn.getAttribute('data-native-title')?.trim() || btn.getAttribute('title')?.trim();
  const ariaLabel = btn.getAttribute('aria-label')?.trim();
  const text = explicit || nativeTitle || ariaLabel || '';
  if (!text) return null;
  const shortcut = btn.getAttribute('data-shortcut')?.trim() || undefined;
  return { text, shortcut };
}

function computePlacement(rect: DOMRect): 'top' | 'bottom' | 'right' | 'left' {
  // Prefer right placement for narrow left-rail buttons
  if (rect.left < 220 && rect.width < 220 && window.innerWidth - rect.right > 260) {
    return 'right';
  }
  // Prefer left placement for narrow right-inspector buttons when room exists
  if (rect.left > window.innerWidth - 380 && rect.left > 260 && rect.height < 48) {
    return 'top';
  }
  if (rect.top < 72) {
    return 'bottom';
  }
  return 'top';
}

export const ButtonTooltipLayer: React.FC = () => {
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const timerRef = useRef<number | null>(null);
  const activeTargetRef = useRef<HTMLElement | null>(null);
  const isShowingRef = useRef(false);

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const restoreNativeTitle = (el: HTMLElement | null) => {
      if (!el) return;
      const saved = el.getAttribute('data-native-title');
      if (saved) {
        el.setAttribute('title', saved);
        el.removeAttribute('data-native-title');
      }
    };

    const hideTooltip = () => {
      clearTimer();
      restoreNativeTitle(activeTargetRef.current);
      activeTargetRef.current = null;
      isShowingRef.current = false;
      setTooltip(null);
    };

    const scheduleShow = (targetEl: HTMLElement, immediate: boolean) => {
      const info = getButtonTooltipInfo(targetEl);
      if (!info) {
        hideTooltip();
        return;
      }

      // Suppress native browser title popup while custom tooltip handles this element
      const nativeTitle = targetEl.getAttribute('title');
      if (nativeTitle) {
        targetEl.setAttribute('data-native-title', nativeTitle);
        targetEl.removeAttribute('title');
      }

      if (activeTargetRef.current && activeTargetRef.current !== targetEl) {
        restoreNativeTitle(activeTargetRef.current);
      }
      activeTargetRef.current = targetEl;
      clearTimer();

      const apply = () => {
        if (!document.contains(targetEl)) return;
        const rect = targetEl.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;
        isShowingRef.current = true;
        setTooltip({
          text: info.text,
          shortcut: info.shortcut,
          rect,
          placement: computePlacement(rect),
        });
      };

      if (immediate) {
        apply();
      } else {
        timerRef.current = window.setTimeout(apply, 90);
      }
    };

    const handleMouseOver = (e: MouseEvent) => {
      const targetEl = e.target as HTMLElement | null;
      if (!targetEl?.closest('[data-plane-tracer-root]')) {
        if (activeTargetRef.current) hideTooltip();
        return;
      }
      const target = targetEl.closest<HTMLElement>(
        'button, [data-tooltip]'
      );
      if (!target) {
        if (activeTargetRef.current) hideTooltip();
        return;
      }
      if (target === activeTargetRef.current) return;
      scheduleShow(target, isShowingRef.current);
    };

    const handleMouseOut = (e: MouseEvent) => {
      const active = activeTargetRef.current;
      if (!active) return;
      const related = e.relatedTarget as Node | null;
      if (related && active.contains(related)) return;
      const nextTarget = (related as HTMLElement | null)?.closest?.(
        'button, [data-tooltip]'
      );
      if (!nextTarget) {
        hideTooltip();
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(
        'button, [data-tooltip]'
      );
      if (!target) return;
      // Only show on keyboard focus-visible to avoid distracting clicks
      if (target.matches(':focus-visible')) {
        scheduleShow(target, true);
      }
    };

    const handlePointerDown = () => {
      hideTooltip();
    };

    const handleScrollOrResize = () => {
      hideTooltip();
    };

    document.addEventListener('mouseover', handleMouseOver, true);
    document.addEventListener('mouseout', handleMouseOut, true);
    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', hideTooltip, true);
    document.addEventListener('mousedown', handlePointerDown, true);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);

    return () => {
      clearTimer();
      restoreNativeTitle(activeTargetRef.current);
      document.removeEventListener('mouseover', handleMouseOver, true);
      document.removeEventListener('mouseout', handleMouseOut, true);
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', hideTooltip, true);
      document.removeEventListener('mousedown', handlePointerDown, true);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, []);

  if (!tooltip) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const maxWidth = 248;
  const gap = 8;

  let left = tooltip.rect.left + tooltip.rect.width / 2;
  let top = tooltip.rect.top - gap;
  let transform = 'translate(-50%, -100%)';

  if (tooltip.placement === 'right') {
    left = Math.min(vw - maxWidth - 10, tooltip.rect.right + gap);
    top = Math.max(12, Math.min(vh - 54, tooltip.rect.top + tooltip.rect.height / 2));
    transform = 'translate(0, -50%)';
  } else if (tooltip.placement === 'bottom') {
    left = Math.max(maxWidth / 2 + 10, Math.min(vw - maxWidth / 2 - 10, left));
    top = Math.min(vh - 48, tooltip.rect.bottom + gap);
    transform = 'translate(-50%, 0)';
  } else {
    left = Math.max(maxWidth / 2 + 10, Math.min(vw - maxWidth / 2 - 10, left));
    top = Math.max(44, tooltip.rect.top - gap);
    transform = 'translate(-50%, -100%)';
  }

  return (
    <div
      role="tooltip"
      data-testid="button-tooltip"
      style={{ left: `${left}px`, top: `${top}px`, transform, maxWidth: `${maxWidth}px` }}
      className="fixed z-[100] pointer-events-none bg-slate-900 text-white border border-slate-700/80 rounded-md px-2.5 py-1.5 text-[11px] leading-snug shadow-lg flex items-center gap-2"
    >
      <span className="text-slate-100">{tooltip.text}</span>
      {tooltip.shortcut && (
        <kbd className="font-mono text-[10px] font-semibold text-slate-200 bg-slate-800 border border-slate-600 rounded px-1 py-0.5 shrink-0">
          {tooltip.shortcut}
        </kbd>
      )}
    </div>
  );
};

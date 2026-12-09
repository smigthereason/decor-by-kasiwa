'use client';
import { useEffect } from 'react';

// A single delegated listener covers dynamically rendered native/custom buttons
// across the root layout, without changing their handlers or submitting twice.
export default function ButtonPressFeedback() {
  useEffect(() => {
    const animations = new Map<HTMLElement, Animation>();
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const stop = () => { for (const animation of animations.values()) animation.cancel(); animations.clear(); };
    const click = (event: MouseEvent) => {
      if (reduce.matches || !(event.target instanceof Element)) return;
      const button = event.target.closest('button, input[type="button"], input[type="submit"], input[type="reset"], [role="button"], summary');
      if (!(button instanceof HTMLElement) || button.matches(':disabled, [aria-disabled="true"]') || button.closest('[inert]')) return;
      if (typeof button.animate !== 'function') return;
      animations.get(button)?.cancel();
      // Individual scale leaves the component's existing transform intact.
      try {
        const animation = button.animate([{scale:'1'}, {scale:'0.97',offset:0.20}, {scale:'1.018',offset:0.62}, {scale:'1'}], {duration:250,easing:'ease-out'});
        animations.set(button,animation);
        const clear=()=>{if(animations.get(button)===animation)animations.delete(button);};
        animation.onfinish=clear; animation.oncancel=clear;
      } catch { /* Feedback must never prevent the real action. */ }
    };
    document.addEventListener('click',click,true);
    reduce.addEventListener('change',stop);
    return () => {document.removeEventListener('click',click,true);reduce.removeEventListener('change',stop);stop();};
  }, []);
  return null;
}

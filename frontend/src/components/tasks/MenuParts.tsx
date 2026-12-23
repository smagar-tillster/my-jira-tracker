import React from 'react';

/** Shared looks of the toolbar menus: the button that opens one and the panel under it. */
export const TRIGGER = (open: boolean) =>
  `inline-flex items-center gap-2 whitespace-nowrap px-3 py-1.5 rounded-xl border text-sm font-medium bg-white text-gray-800 transition-colors ${open ? 'border-blue-500 ring-2 ring-blue-100' : 'border-gray-300 hover:border-gray-400 hover:bg-gray-50'}`;
export const PANEL = 'absolute z-50 mt-2 left-0 min-w-[14rem] w-max bg-white border border-gray-200 rounded-2xl shadow-xl p-1.5';
export const ROW = (on: boolean) => `flex w-full items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm cursor-pointer transition-colors ${on ? 'bg-blue-50 text-blue-700 font-medium' : 'text-gray-700 hover:bg-gray-100'}`;

export const Chevron: React.FC<{ open: boolean }> = ({ open }) => (
  <svg viewBox="0 0 20 20" className={`w-4 h-4 text-gray-500 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M5 8l5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const Check: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
    <path d="M4.5 10.5l3.5 3.5 7.5-8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

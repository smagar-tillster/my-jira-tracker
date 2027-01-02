import React from 'react';

/** The search box of Tasks and Latest Updates; it fills the room it is given. */
const SearchInput: React.FC<{ value: string; onChange: (value: string) => void; placeholder: string }> = ({ value, onChange, placeholder }) => (
  <input type="text" placeholder={placeholder} aria-label="Search" value={value} onChange={(e) => onChange(e.target.value)}
    className="w-full px-3 py-1 text-sm border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500" />
);

export default SearchInput;

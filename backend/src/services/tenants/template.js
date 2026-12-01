// The default onboarding checklist. A tenant gets its own copy when it starts onboarding, and edits that copy.
// Groups and items are in the order shown on the page.
export const DEFAULT_CHECKLIST = [
  { title: 'Setup and configs', items: ['Tenant config', 'Lab', 'VMs', 'Full epic grooming: standard tickets and aligned dates', 'Final config list and setup'] },
  { title: 'Menu', items: ['Menu matrix review: key products and menu structures', 'CYMs', 'Day parts', 'Languages'] },
  {
    title: 'Software',
    items: ['Figma readiness check', 'FE status', 'BE status', 'DSM updates', 'Attract loop', 'CYM', 'Fiscal', 'Portal admin', 'Loyalty', 'Cash machine', 'Payments', 'POS injection', 'Receipts: print and QR', 'DAS requirements', 'Table service'],
  },
  {
    title: 'Review',
    items: ['Full menu QA review and issues', 'UX team review', 'Internal product review', 'Menu automation run', 'Passed QA: menu', 'Passed QA: software and end to end', 'Customer feedback', 'ORB testing'],
  },
  { title: 'Support', items: ['Monitoring', 'OCC data flow and reports check', 'Support team turnover', 'Production testing'] },
];

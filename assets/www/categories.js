// Built-in categories. Your own categories are stored in the database.
// kind: income | expense | loan      flow: in | out
export const CATEGORIES = [
  { id: 'pg_rent',      name: 'PG Rent',                     icon: '🏠', kind: 'expense', flow: 'out' },
  { id: 'groceries',    name: 'Groceries',                   icon: '🛒', kind: 'expense', flow: 'out' },
  { id: 'travelling',   name: 'Travelling',                  icon: '🚌', kind: 'expense', flow: 'out' },
  { id: 'gym_fee',      name: 'Gym Fee',                     icon: '🏋️', kind: 'expense', flow: 'out' },
  { id: 'diet',         name: 'Diet',                        icon: '🥗', kind: 'expense', flow: 'out' },
  { id: 'food',         name: 'Food Expenses',               icon: '🍔', kind: 'expense', flow: 'out' },
  { id: 'other_expense',name: 'Other Expense',               icon: '📦', kind: 'expense', flow: 'out' },
  { id: 'salary',       name: 'Salary',                      icon: '💼', kind: 'income',  flow: 'in' },
  { id: 'other_income', name: 'Other Income',                icon: '💰', kind: 'income',  flow: 'in' },
  { id: 'lent',         name: 'Money Lent to Friends',       icon: '💸', kind: 'loan',    flow: 'out' },
  { id: 'borrowed',     name: 'Money Borrowed from Friends', icon: '🤝', kind: 'loan',    flow: 'in' },
  { id: 'lent_back',    name: 'Friend Paid Me Back',         icon: '↩️', kind: 'loan',    flow: 'in' },
  { id: 'repaid',       name: 'I Repaid a Friend',           icon: '✅', kind: 'loan',    flow: 'out' },
];
export const CATEGORY_BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

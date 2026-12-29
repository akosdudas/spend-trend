export type Screen = 'Dashboard' | 'Analyze' | 'Transactions' | 'Rules' | 'Settings';

export const screens: Array<{ name: Screen; icon: string }> = [
  { name: 'Dashboard', icon: '▦' }, { name: 'Analyze', icon: '⌕' }, { name: 'Transactions', icon: '▤' },
  { name: 'Rules', icon: '⌘' }, { name: 'Settings', icon: '⚙' },
];

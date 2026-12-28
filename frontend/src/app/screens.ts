export type Screen = 'Dashboard' | 'Analyze' | 'Data' | 'Profiles' | 'Rules' | 'Groups' | 'Historical' | 'Settings';

export const screens: Array<{ name: Screen; icon: string }> = [
  { name: 'Dashboard', icon: '▦' }, { name: 'Analyze', icon: '⌕' }, { name: 'Data', icon: '▤' },
  { name: 'Profiles', icon: '◉' }, { name: 'Rules', icon: '⌘' }, { name: 'Groups', icon: '◎' },
  { name: 'Historical', icon: '◷' }, { name: 'Settings', icon: '⚙' },
];

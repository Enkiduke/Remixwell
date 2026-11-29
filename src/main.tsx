import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { FluentProvider, createDarkTheme, type BrandVariants, type Theme } from '@fluentui/react-components';
import { App } from './ui/App';
import './ui/app.css';

// A violet brand ramp (Clipchamp-like accent) on Fluent's dark theme.
const brand: BrandVariants = {
  10: '#070417', 20: '#140C35', 30: '#1E1152', 40: '#28156B', 50: '#321A84', 60: '#3D1F9E', 70: '#4824B8',
  80: '#5A2FD6', 90: '#6A3DF0', 100: '#7B52F4', 110: '#8A67F6', 120: '#997BF8', 130: '#A890F9', 140: '#B7A5FB',
  150: '#C7BAFC', 160: '#D7CFFD',
};

const theme: Theme = {
  ...createDarkTheme(brand),
  colorNeutralBackground1: '#1f1f2b',
  colorNeutralBackground2: '#1a1a25',
  colorNeutralBackground3: '#15151e',
  colorBrandForeground1: brand[120],
  colorBrandForeground2: brand[130],
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <FluentProvider theme={theme} style={{ height: '100%', background: 'transparent' }}>
      <App />
    </FluentProvider>
  </StrictMode>,
);

// Dev-only handle for debugging and automated checks in the browser console.
if (import.meta.env.DEV) {
  void Promise.all([import('./project/store'), import('./player/player'), import('./ui/SidePanel')]).then(([store, p, panel]) => {
    Object.assign(window, { __rw: { useEditor: store.useEditor, player: p.player, importAndAdd: panel.importAndAdd } });
  });
}

// End-to-end self-test, only when launched with REMIXWELL_SELFTEST (works in the packaged app too; loaded lazily).
const bridge = (window as unknown as { remixwell?: { selfTest: string | null; selfTestOptions: string | null } }).remixwell;
if (bridge?.selfTest) {
  const output = bridge.selfTest;
  const options = bridge.selfTestOptions ? JSON.parse(bridge.selfTestOptions) : {};
  void import('./dev/selfTest').then((m) => setTimeout(() => void m.runSelfTest(output, options), 1500));
}

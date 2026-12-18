import { Capacitor, registerPlugin } from '@capacitor/core';
import type { AppTab, ReaderTheme } from '../types/library';

export type SystemBarIconStyle = 'light' | 'dark';

export interface SystemBarConfig {
  /** 'light' = dark/black icons for light backgrounds; 'dark' = light/white icons for dark backgrounds */
  statusBarStyle: SystemBarIconStyle;
  /** 'light' = dark/black icons for light backgrounds; 'dark' = light/white icons for dark backgrounds */
  navigationBarStyle: SystemBarIconStyle;
  /** 'transparent' for Edge-to-Edge or explicit #RRGGBB hex color */
  statusBarColor: string;
  /** 'transparent' for Edge-to-Edge or explicit #RRGGBB hex color */
  navigationBarColor: string;
  /** Native window & WebView surface color behind transparent bars */
  backgroundColor: string;
  /** Browser & PWA <meta name="theme-color"> value */
  themeColor: string;
  /** Enables transparent Edge-to-Edge rendering behind system bars */
  edgeToEdge: boolean;
}

export interface SystemBarAppearanceInput {
  appDarkMode: boolean;
  readerTheme: ReaderTheme;
  activeTab: AppTab;
  isSpotlightOpen: boolean;
  isAdminRoute?: boolean;
  /** Optional override for custom or gradient screens (e.g. dark top + gradient bottom) */
  customOverride?: Partial<SystemBarConfig> | null;
}

export interface SafeAreaInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

interface NativeSystemBarsPlugin {
  setStyle(options: {
    statusBarStyle: SystemBarIconStyle;
    navigationBarStyle: SystemBarIconStyle;
    statusBarColor: string;
    navigationBarColor: string;
    backgroundColor: string;
    edgeToEdge: boolean;
  }): Promise<void>;
  getInsets(): Promise<SafeAreaInsets>;
}

const NativeSystemBars = registerPlugin<NativeSystemBarsPlugin>('AppSystemBars');

/**
 * Resolves the exact Android/Web system bar appearance (status bar, navigation bar,
 * icon contrast, edge-to-edge transparency, and theme-color) from the active app state.
 */
export function resolveSystemBarAppearance(input: SystemBarAppearanceInput): SystemBarConfig {
  let base: SystemBarConfig;

  if (input.isSpotlightOpen) {
    // Full-screen dark gradient Spotlight reel: edge-to-edge transparent bars with crisp white icons
    base = {
      statusBarStyle: 'dark',
      navigationBarStyle: 'dark',
      statusBarColor: 'transparent',
      navigationBarColor: 'transparent',
      backgroundColor: '#070B14',
      themeColor: '#070B14',
      edgeToEdge: true,
    };
  } else if (input.appDarkMode) {
    // Dark / Obsidian Theme: edge-to-edge transparent bars blending into #0D111A / #090B10 with white icons
    base = {
      statusBarStyle: 'dark',
      navigationBarStyle: 'dark',
      statusBarColor: 'transparent',
      navigationBarColor: 'transparent',
      backgroundColor: '#090B10',
      themeColor: '#090B10',
      edgeToEdge: true,
    };
  } else if (input.activeTab === 'read' && input.readerTheme === 'warm' && !input.isAdminRoute) {
    // Warm Editorial Reader Theme: light-contrast dark icons over warm paper surface
    base = {
      statusBarStyle: 'light',
      navigationBarStyle: 'light',
      statusBarColor: 'transparent',
      navigationBarColor: 'transparent',
      backgroundColor: '#FAF6EE',
      themeColor: '#FAF6EE',
      edgeToEdge: true,
    };
  } else {
    // Light / White Theme: edge-to-edge transparent bars blending into white header & light canvas with dark icons
    base = {
      statusBarStyle: 'light',
      navigationBarStyle: 'light',
      statusBarColor: 'transparent',
      navigationBarColor: 'transparent',
      backgroundColor: '#F4F6FA',
      themeColor: '#FFFFFF',
      edgeToEdge: true,
    };
  }

  if (input.customOverride) {
    return {
      ...base,
      ...input.customOverride,
    };
  }

  return base;
}

export function applySafeAreaInsetsToRoot(insets: SafeAreaInsets): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const clamp = (value: number) => (Number.isFinite(value) && value > 0 ? Math.round(value) : 0);
  root.style.setProperty('--app-safe-top', `${clamp(insets.top)}px`);
  root.style.setProperty('--app-safe-bottom', `${clamp(insets.bottom)}px`);
  root.style.setProperty('--app-safe-left', `${clamp(insets.left)}px`);
  root.style.setProperty('--app-safe-right', `${clamp(insets.right)}px`);
}

export async function syncNativeSafeAreaInsets(): Promise<SafeAreaInsets | null> {
  if (typeof window === 'undefined' || !Capacitor.isNativePlatform()) {
    return null;
  }

  try {
    const insets = await NativeSystemBars.getInsets();
    applySafeAreaInsetsToRoot(insets);
    return insets;
  } catch {
    return null;
  }
}

export async function applySystemBars(config: SystemBarConfig): Promise<void> {
  if (typeof document !== 'undefined') {
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', config.themeColor);
    document.documentElement.style.colorScheme =
      config.statusBarStyle === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.systemBarStyle = config.statusBarStyle;
    document.documentElement.dataset.navBarStyle = config.navigationBarStyle;
  }

  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    try {
      await NativeSystemBars.setStyle({
        statusBarStyle: config.statusBarStyle,
        navigationBarStyle: config.navigationBarStyle,
        statusBarColor: config.statusBarColor,
        navigationBarColor: config.navigationBarColor,
        backgroundColor: config.backgroundColor,
        edgeToEdge: config.edgeToEdge,
      });
    } catch {
      // Non-fatal fallback if plugin bridge is unavailable
    }
  }
}

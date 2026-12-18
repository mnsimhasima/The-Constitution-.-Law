import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveSystemBarAppearance } from './systemBars.ts';

describe('resolveSystemBarAppearance', () => {
  it('uses light edge-to-edge bars with dark icons in Light theme', () => {
    const config = resolveSystemBarAppearance({
      appDarkMode: false,
      readerTheme: 'light',
      activeTab: 'home',
      isSpotlightOpen: false,
    });

    assert.equal(config.statusBarStyle, 'light');
    assert.equal(config.navigationBarStyle, 'light');
    assert.equal(config.statusBarColor, 'transparent');
    assert.equal(config.navigationBarColor, 'transparent');
    assert.equal(config.themeColor, '#FFFFFF');
    assert.equal(config.backgroundColor, '#F4F6FA');
    assert.equal(config.edgeToEdge, true);
  });

  it('uses dark edge-to-edge bars with white icons in Dark theme', () => {
    const config = resolveSystemBarAppearance({
      appDarkMode: true,
      readerTheme: 'dark',
      activeTab: 'library',
      isSpotlightOpen: false,
    });

    assert.equal(config.statusBarStyle, 'dark');
    assert.equal(config.navigationBarStyle, 'dark');
    assert.equal(config.statusBarColor, 'transparent');
    assert.equal(config.navigationBarColor, 'transparent');
    assert.equal(config.themeColor, '#090B10');
    assert.equal(config.backgroundColor, '#090B10');
    assert.equal(config.edgeToEdge, true);
  });

  it('switches to warm paper surface with dark icons in Warm Reader mode', () => {
    const config = resolveSystemBarAppearance({
      appDarkMode: false,
      readerTheme: 'warm',
      activeTab: 'read',
      isSpotlightOpen: false,
    });

    assert.equal(config.statusBarStyle, 'light');
    assert.equal(config.navigationBarStyle, 'light');
    assert.equal(config.themeColor, '#FAF6EE');
    assert.equal(config.backgroundColor, '#FAF6EE');
    assert.equal(config.edgeToEdge, true);
  });

  it('overrides Light theme with dark transparent bars when full-screen Spotlight is open', () => {
    const config = resolveSystemBarAppearance({
      appDarkMode: false,
      readerTheme: 'light',
      activeTab: 'home',
      isSpotlightOpen: true,
    });

    assert.equal(config.statusBarStyle, 'dark');
    assert.equal(config.navigationBarStyle, 'dark');
    assert.equal(config.statusBarColor, 'transparent');
    assert.equal(config.navigationBarColor, 'transparent');
    assert.equal(config.themeColor, '#070B14');
    assert.equal(config.edgeToEdge, true);
  });

  it('supports independent status & navigation bar overrides for custom/gradient screens', () => {
    const config = resolveSystemBarAppearance({
      appDarkMode: false,
      readerTheme: 'light',
      activeTab: 'home',
      isSpotlightOpen: false,
      customOverride: {
        statusBarStyle: 'dark',
        navigationBarStyle: 'dark',
        themeColor: '#0A1628',
      },
    });

    assert.equal(config.statusBarStyle, 'dark');
    assert.equal(config.navigationBarStyle, 'dark');
    assert.equal(config.edgeToEdge, true);
    assert.equal(config.themeColor, '#0A1628');
  });
});

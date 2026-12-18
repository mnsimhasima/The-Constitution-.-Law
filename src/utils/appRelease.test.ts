import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURRENT_APP_VERSION,
  CURRENT_APP_VERSION_CODE,
  compareSemver,
  formatApkByteSize,
  isReleaseNewerThanInstalled,
  isSafeApkDownloadUrl,
} from './appRelease';

test('compareSemver compares major, minor, and patch versions accurately', () => {
  assert.equal(compareSemver('2.0.5', '2.1.0'), -1);
  assert.equal(compareSemver('2.1.0', '2.0.5'), 1);
  assert.equal(compareSemver('v2.1.0', '2.1.0'), 0);
  assert.equal(compareSemver('2.1.0', '2.1.1'), -1);
  assert.equal(compareSemver('3.0.0', '2.9.9'), 1);
});

test('isReleaseNewerThanInstalled detects newer versionCode and semver upgrades', () => {
  assert.equal(
    isReleaseNewerThanInstalled(
      { version: '2.0.5', versionCode: 6 },
      { version: CURRENT_APP_VERSION, versionCode: CURRENT_APP_VERSION_CODE }
    ),
    true
  );

  assert.equal(
    isReleaseNewerThanInstalled(
      { version: CURRENT_APP_VERSION, versionCode: CURRENT_APP_VERSION_CODE },
      { version: CURRENT_APP_VERSION, versionCode: CURRENT_APP_VERSION_CODE }
    ),
    false
  );

  assert.equal(
    isReleaseNewerThanInstalled(
      { version: '2.1.0', versionCode: 7 },
      { version: '2.1.1', versionCode: 8 }
    ),
    true
  );

  // Semver fallback when versionCode is omitted
  assert.equal(
    isReleaseNewerThanInstalled({ version: '2.0.5' }, { version: '2.1.0' }),
    true
  );
});

test('formatApkByteSize formats byte sizes clearly for mobile update UI', () => {
  assert.equal(formatApkByteSize(26_500_000), '25.3 MB');
  assert.equal(formatApkByteSize(512 * 1024), '512 KB');
  assert.equal(formatApkByteSize(null), 'Ready to download');
});

test('isSafeApkDownloadUrl allows only trusted HTTPS release domains or /api/android/ paths', () => {
  assert.equal(isSafeApkDownloadUrl('/api/android/apk-bundle'), true);
  assert.equal(
    isSafeApkDownloadUrl(
      'https://ais-pre-23e5d63ichap2ss45ln7br-1010262055688.asia-east1.run.app/api/android/apk'
    ),
    true
  );
  assert.equal(
    isSafeApkDownloadUrl('https://zrqpxbptvtzrkvjllqyk.supabase.co/storage/v1/object/public/releases/app.apk'),
    true
  );
  assert.equal(isSafeApkDownloadUrl('https://evil.example.com/malicious.apk'), false);
  assert.equal(isSafeApkDownloadUrl('https://127.0.0.1/app.apk'), false);
  assert.equal(isSafeApkDownloadUrl('/api/android/../../etc/passwd'), false);
  assert.equal(isSafeApkDownloadUrl('http://evil.example.com/app.apk'), false);
  assert.equal(isSafeApkDownloadUrl('javascript:alert(1)'), false);
  assert.equal(isSafeApkDownloadUrl(''), false);
});

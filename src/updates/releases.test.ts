import assert from 'node:assert/strict';
import { test } from 'node:test';

import { androidSigner, androidUpdate, findCandidate, releasePage, shouldPromptForUpdate } from './releases.ts';

const sha256 = '1'.repeat(64);

test('a skipped release stays quiet while the next build can warn again', () => {
  assert.equal(shouldPromptForUpdate(6, null), true);
  assert.equal(shouldPromptForUpdate(6, '6'), false);
  assert.equal(shouldPromptForUpdate(5, '6'), false);
  assert.equal(shouldPromptForUpdate(7, '6'), true);
  assert.equal(shouldPromptForUpdate(6, 'invalid'), true);
});
function release(tag: string, prerelease = false) {
  const version = tag.slice(1).split('-')[0];
  return {
    tag_name: tag, prerelease, draft: false,
    assets: [`rinspace-app-${version}.apk`, 'apk-provenance.json'].map(name => ({
      name, state: 'uploaded', digest: `sha256:${sha256}`, size: 300,
      browser_download_url: `${releasePage}/download/${tag}/${name}`,
    })),
  };
}

test('uses numeric versions and permits previews only for the preview channel', () => {
  const releases = [release('v0.9.0'), release('v0.12.0-preview.1', true), release('v0.10.0')];
  assert.equal(findCandidate(releases, '0.2.0', false)?.version, '0.10.0');
  assert.equal(findCandidate(releases, '0.2.0', true)?.version, '0.12.0');
  assert.equal(findCandidate(releases, '0.12.0', true), undefined);
  assert.equal(findCandidate([{ ...releases[0], draft: true }], '0.2.0', false), undefined);
  assert.equal(findCandidate([release('v0.13.0-rc.1')], '0.2.0', true), undefined);
});

test('offers only the bound APK from the official signer and a higher Android build number', () => {
  const candidate = findCandidate([release('v0.10.0')], '0.2.0', false)!;
  const manifest = { source: '2'.repeat(40), version: candidate.version, versionCode: 4,
    asset: 'rinspace-app-0.10.0.apk', sha256, signingCertificateSha256: androidSigner };
  assert.equal(androidUpdate(candidate, manifest, 3).download, `${releasePage}/download/v0.10.0/rinspace-app-0.10.0.apk`);
  for (const invalid of [
    { versionCode: 3 }, { versionCode: 4.1 }, { sha256: '3'.repeat(64) }, { signingCertificateSha256: '4'.repeat(64) },
    { asset: 'other.apk' }, { version: '0.11.0' }, { source: 'main' },
  ]) assert.throws(() => androidUpdate(candidate, { ...manifest, ...invalid }, 3));
  const spoofed = release('v0.11.0');
  spoofed.assets[0].browser_download_url = 'https://example.net/latest.apk';
  assert.equal(findCandidate([spoofed], '0.2.0', false), undefined);
});

test('selects a domestic signed APK while respecting the installed version and update channel', async () => {
  const { androidMirror, mirrorUpdate } = await import('./releases.ts');
  const record = {
    packageName: 'com.rinspace.app', tag: 'v0.2.2-preview.1', prerelease: true,
    source: 'f'.repeat(40), version: '0.2.2', versionCode: 5, size: 86_271_341,
    asset: 'rinspace-app-0.2.2.apk', sha256, signingCertificateSha256: androidSigner,
    download: 'https://wrong-origin.example/update.apk',
  };
  const index = { schemaVersion: 1, releases: [record] };
  assert.equal(mirrorUpdate(index, '0.2.1', 4, true)?.download,
    `${androidMirror}/releases/v0.2.2-preview.1/rinspace-app-0.2.2.apk`);
  assert.equal(mirrorUpdate(index, '0.2.1', 4, false), undefined);
  assert.equal(mirrorUpdate(index, '0.2.2', 5, true), undefined);
  assert.equal(mirrorUpdate(index, '0.2.1', 5, true), undefined);
  assert.throws(() => mirrorUpdate({ ...index, releases: [{ ...record, signingCertificateSha256: sha256 }] }, '0.2.1', 4, true));
  assert.throws(() => mirrorUpdate({ ...index, releases: [{ ...record, tag: '../v0.2.2' }] }, '0.2.1', 4, true));
});

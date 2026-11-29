export const releaseRepository = 'rinspacehq/rinspace-app';
export const androidDownloadPage = 'https://rinspace.com/download';
export const androidMirror = 'https://rinspace.com/download/android';
export const releasePage = `https://github.com/${releaseRepository}/releases`;
export const androidSigner = '3bab2ee7dc1d11c28c004434cae4d457ab52dcbfff0e63bf1fce4f9f433de726';

type Asset = { name: string; browser_download_url: string; digest: string; size: number };
type Candidate = { version: string; tag: string; apk: Asset; provenance: Asset };
export type AndroidUpdate = { version: string; versionCode: number; download: string; size: number; details: string };

export function shouldPromptForUpdate(versionCode: number, skipped: string | null) {
  const skippedCode = Number(skipped);
  return !Number.isSafeInteger(skippedCode) || skippedCode <= 0 || versionCode > skippedCode;
}

const hash = /^[a-f0-9]{64}$/;
const tagPattern = /^v(\d{1,5}\.\d{1,5}\.\d{1,5})(?:-preview\.[1-9]\d*)?$/;
const digest = /^sha256:[a-f0-9]{64}$/;

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function asset(assets: unknown[], tag: string, name: string): Asset | undefined {
  const item = assets.find(value => object(value) && value.name === name);
  if (!object(item) || item.state !== 'uploaded' || typeof item.digest !== 'string' || !digest.test(item.digest)
    || typeof item.size !== 'number' || !Number.isSafeInteger(item.size) || item.size <= 0) return;
  const url = `${releasePage}/download/${tag}/${name}`;
  if (item.browser_download_url !== url) return;
  return { name, browser_download_url: url, digest: item.digest, size: item.size };
}

function compareVersions(left: string, right: string) {
  const current = left.split('.').map(Number);
  const other = right.split('.').map(Number);
  return current[0] - other[0] || current[1] - other[1] || current[2] - other[2];
}

export function findCandidate(releases: unknown, installedVersion: string, previews: boolean): Candidate | undefined {
  if (!Array.isArray(releases)) throw new Error('Invalid releases');
  const candidates: Candidate[] = [];
  for (const item of releases) {
    if (!object(item) || item.draft !== false || typeof item.prerelease !== 'boolean' || typeof item.tag_name !== 'string'
      || !Array.isArray(item.assets) || (item.prerelease && !previews)) continue;
    const [, version] = tagPattern.exec(item.tag_name) ?? [];
    if (!version || compareVersions(version, installedVersion) <= 0) continue;
    const apk = asset(item.assets, item.tag_name, `rinspace-app-${version}.apk`);
    const provenance = asset(item.assets, item.tag_name, 'apk-provenance.json');
    if (apk && provenance && provenance.size <= 16_384) candidates.push({ version, tag: item.tag_name, apk, provenance });
  }
  return candidates.sort((a, b) => compareVersions(b.version, a.version))[0];
}

export function androidUpdate(candidate: Omit<Candidate, 'provenance'>, metadata: unknown, installedCode: number): AndroidUpdate {
  if (!object(metadata) || metadata.version !== candidate.version || metadata.asset !== candidate.apk.name
    || typeof metadata.source !== 'string' || !/^[a-f0-9]{40}$/.test(metadata.source)
    || typeof metadata.versionCode !== 'number' || !Number.isSafeInteger(metadata.versionCode) || metadata.versionCode <= installedCode
    || metadata.versionCode > 2_100_000_000 || metadata.signingCertificateSha256 !== androidSigner
    || typeof metadata.sha256 !== 'string' || !hash.test(metadata.sha256) || `sha256:${metadata.sha256}` !== candidate.apk.digest) {
    throw new Error('Invalid Android release evidence');
  }
  return {
    version: candidate.version, versionCode: metadata.versionCode, download: candidate.apk.browser_download_url,
    size: candidate.apk.size, details: `${releasePage}/tag/${candidate.tag}`,
  };
}

export function mirrorUpdate(index: unknown, installedVersion: string, installedCode: number, previews: boolean): AndroidUpdate | undefined {
  if (!object(index) || index.schemaVersion !== 1 || !Array.isArray(index.releases) ||
    index.releases.length < 1 || index.releases.length > 12) throw new Error('Invalid Android mirror index');

  const updates: AndroidUpdate[] = [];
  for (const item of index.releases) {
    if (!object(item) || item.packageName !== 'com.rinspace.app' || typeof item.tag !== 'string' ||
      typeof item.prerelease !== 'boolean' || typeof item.size !== 'number' || !Number.isSafeInteger(item.size) ||
      item.size < 1 || item.size > 300 * 1024 * 1024 || typeof item.sha256 !== 'string') {
      throw new Error('Invalid Android mirror release');
    }
    const [, version] = tagPattern.exec(item.tag) ?? [];
    if (!version || item.prerelease !== item.tag.includes('-preview.')) throw new Error('Invalid Android mirror tag');
    const name = `rinspace-app-${version}.apk`;
    const update = androidUpdate({
      tag: item.tag,
      version,
      apk: {
        name, size: item.size, digest: `sha256:${item.sha256}`,
        browser_download_url: `${androidMirror}/releases/${item.tag}/${name}`,
      },
    }, item, 0);
    if ((previews || !item.prerelease) && update.versionCode > installedCode && compareVersions(version, installedVersion) > 0) {
      updates.push(update);
    }
  }
  return updates.sort((a, b) => b.versionCode - a.versionCode)[0];
}

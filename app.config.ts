import type { ConfigContext, ExpoConfig } from 'expo/config';

export default function ({ config }: ConfigContext): ExpoConfig {
  const projectId = process.env.RINSPACE_EAS_PROJECT_ID?.trim();
  const googleServicesFile = process.env.RINSPACE_ANDROID_GOOGLE_SERVICES_FILE?.trim();
  const appleTeamId = process.env.RINSPACE_IOS_TEAM_ID?.trim();

  return {
    ...config,
    name: config.name ?? '芥子环',
    slug: config.slug ?? 'rinspace-app',
    extra: projectId ? { ...config.extra, eas: { ...config.extra?.eas, projectId } } : config.extra,
    android: { ...config.android, ...(googleServicesFile ? { googleServicesFile } : {}) },
    ios: { ...config.ios, ...(appleTeamId ? { appleTeamId } : {}) },
  };
}

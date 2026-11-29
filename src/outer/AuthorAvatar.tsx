import { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { usePalette } from '../inner/ui';
import { fromSite } from './api';
import { cachedAuthorAvatar, loadAuthorAvatar } from './authorProfiles';

export function AuthorAvatar({ author, name, url, size }: { author?: string; name: string; url?: string; size: number }) {
  const palette = usePalette();
  const direct = typeof url === 'string' && url.trim() ? fromSite(url) : undefined;
  const [lookup, setLookup] = useState<{ author: string; avatar?: string }>();
  const [failed, setFailed] = useState<string>();
  const [loaded, setLoaded] = useState<string>();
  const avatar = direct && direct !== failed ? direct :
    author && (lookup?.author === author ? lookup.avatar : cachedAuthorAvatar(author));
  useEffect(() => {
    if ((direct && direct !== failed) || !author) return;
    let current = true;
    void loadAuthorAvatar(author).then(avatar => { if (current) setLookup({ author, avatar }); });
    return () => { current = false; };
  }, [author, direct, failed]);

  return <View style={[styles.frame, { width: size, height: size, borderRadius: size / 2, backgroundColor: palette.background }]}
    testID={avatar && avatar === loaded && avatar !== failed ? 'rinspace-author-avatar-loaded' : undefined}>
    <Text style={{ color: palette.secondary, fontSize: Math.round(size * 0.43), fontWeight: '700' }}>
      {Array.from(name.trim())[0]?.toUpperCase()}
    </Text>
    {avatar && avatar !== failed ? <Image key={avatar} source={{ uri: avatar }} style={StyleSheet.absoluteFill}
      onLoad={() => setLoaded(avatar)} onError={() => setFailed(avatar)} /> : null}
  </View>;
}

const styles = StyleSheet.create({
  frame: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 },
});

import Feather from '@expo/vector-icons/Feather';
import { fetch } from 'expo/fetch';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { siteOrigin } from '../navigation';
import type { Status } from './api';
import { publicationLink, publicationSummary } from './publicationLink';
import type { PublicationKind, PublicationSummary } from './publicationLink';
import { t, usePalette } from './ui';

type Entry = { expires: number; result: Promise<PublicationSummary | undefined> };
const entries = new Map<string, Entry>();

async function readSummary(id: string, kind: PublicationKind) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch(`${siteOrigin}/api/content/${id}`, {
      headers: { Accept: 'application/json', Range: 'bytes=0-24575' }, signal: controller.signal, credentials: 'omit',
    });
    if (!response.ok || !response.body) return;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let prefix = '';
    let remaining = 24 * 1024;
    try {
      while (remaining > 0) {
        const chunk = await reader.read();
        if (chunk.done) break;
        const bytes = chunk.value.subarray(0, remaining);
        remaining -= bytes.byteLength;
        prefix += decoder.decode(bytes, { stream: true });
        const summary = publicationSummary(prefix, id, kind);
        if (summary) return summary;
      }
    } finally {
      void reader.cancel().catch(() => undefined);
    }
  } finally { clearTimeout(timeout); controller.abort(); }
}

function summaryFor(id: string, kind: PublicationKind) {
  const now = Date.now();
  const key = `${kind}:${id}`;
  const cached = entries.get(key);
  if (cached && cached.expires > now) return cached.result;
  if (entries.size >= 64) {
    const oldest = entries.keys().next().value;
    if (oldest) entries.delete(oldest);
  }
  const result = readSummary(id, kind).catch(() => undefined);
  entries.set(key, { expires: now + 5 * 60_000, result });
  return result;
}

export function PublicationLinkCard({ content, card, open }: {
  content: string;
  card?: Status['card'];
  open: (url: string) => void;
}) {
  const palette = usePalette();
  const reference = publicationLink(content, card?.url);
  const id = reference?.id;
  const kind = reference?.kind;
  const [resolved, setResolved] = useState<{ id: string; kind: PublicationKind; summary: PublicationSummary }>();
  useEffect(() => {
    if (!id || !kind) return;
    let current = true;
    void summaryFor(id, kind).then(summary => { if (current && summary) setResolved({ id, kind, summary }); });
    return () => { current = false; };
  }, [id, kind]);

  const summary = resolved?.id === id && resolved?.kind === kind ? resolved?.summary : undefined;
  if (!reference || !summary?.title) return null;
  const book = reference.kind === 'book';
  return <Pressable accessibilityRole="link" testID={`rinspace-publication-link-${reference.id}`}
    accessibilityLabel={summary.title} onPress={() => open(reference.href)}
    style={({ pressed }) => [styles.card, { borderColor: palette.line, backgroundColor: palette.background, opacity: pressed ? 0.65 : 1 }]}>
    <View style={styles.label}>
      <Feather name={book ? 'book-open' : 'file-text'} size={15} color={palette.accent} />
      <Text style={{ color: palette.secondary, fontSize: 12 }}>{book ? t('书籍', 'Book') : t('文章', 'Article')}</Text>
    </View>
    <Text numberOfLines={2} style={{ color: palette.text, fontWeight: '700', fontSize: 16 }}>{summary.title}</Text>
    {summary.author ? <Text numberOfLines={1} style={{ color: palette.secondary, fontSize: 13 }}>{summary.author}</Text> : null}
    {summary.excerpt ? <Text numberOfLines={2} style={{ color: palette.secondary, lineHeight: 19 }}>{summary.excerpt}</Text> : null}
  </Pressable>;
}

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 11, marginTop: 8, padding: 11, gap: 4 },
  label: { flexDirection: 'row', alignItems: 'center', gap: 5 },
});

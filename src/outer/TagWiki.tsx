import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Feedback, t, usePalette } from '../inner/ui';
import { outerTag, publicationPdfUrl } from './api';
import type { PublicTag } from './api';
import { ArticleBody, markdownPreview } from './ArticleBody';
import { PublicationLink } from './PublicationHeader';

export type ResolvedTag = { lookup: string; id: string };

export function TagWiki({ id, onLink, onResolved, onLocalJump }: {
  id: string; onLink: (url: string) => void; onResolved: (tag: ResolvedTag) => void;
  onLocalJump: (offset: number) => void;
}) {
  const palette = usePalette();
  const [tag, setTag] = useState<PublicTag>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const cardOffset = useRef(0);
  useEffect(() => {
    const operation = new AbortController();
    setFailed(false);
    void outerTag(id, operation.signal).then(result => {
      if (!operation.signal.aborted) {
        setTag(result);
        onResolved({ lookup: id, id: String(result.tag_id) });
      }
    }).catch(() => { if (!operation.signal.aborted) setFailed(true); });
    return () => operation.abort();
  }, [attempt, id, onResolved]);

  const html = useMemo(() => {
    const usage = tag?.usage_excerpt?.trim() ? markdownPreview(tag.usage_excerpt) : '';
    const wiki = tag?.html || tag?.parsedText || (tag?.excerpt ? markdownPreview(tag.excerpt) : '');
    return usage + wiki;
  }, [tag]);
  if (!tag) return <Feedback loading={!failed} message={failed ? t('暂时无法打开标签', 'Couldn’t open the tag') : undefined}
    retry={failed ? () => setAttempt(value => value + 1) : undefined} />;
  const pdf = publicationPdfUrl({ id: String(tag.tag_id), type: 'tag', publicationPdf: tag.publicationPdf });
  return <>
    <View onLayout={event => { cardOffset.current = event.nativeEvent.layout.y; }}
      style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.line }]}>
      <Text accessibilityRole="header" testID="rinspace-native-tag-wiki" style={[styles.title, { color: palette.accent }]}>
        {tag.displayName || tag.name || tag.slug_name}
      </Text>
      {html ? <ArticleBody html={html} onLink={onLink} onLocalJump={y => onLocalJump(cardOffset.current + y)} /> : null}
      {pdf && <PublicationLink title={t('查看 PDF', 'View PDF')} icon="file-text" onPress={() => onLink(pdf)} />}
    </View>
    <Text accessibilityRole="header" style={[styles.section, { color: palette.secondary }]}>{t('相关内容', 'Related content')}</Text>
  </>;
}

const styles = StyleSheet.create({
  card: { margin: 11, padding: 15, borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, gap: 12 },
  title: { fontSize: 26, fontWeight: '700' },
  section: { paddingHorizontal: 15, paddingTop: 4, paddingBottom: 9, fontWeight: '700' },
});

import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation } from 'd3-force';
import type { SimulationLinkDatum, SimulationNodeDatum } from 'd3-force';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, G, Line, Text as SvgText } from 'react-native-svg';

import { request } from '../inner/api';
import { Feedback, t, usePalette } from '../inner/ui';
import { readPublicCache, writePublicCache } from '../publicCache';
import { fromSite } from './api';

interface GraphNode extends SimulationNodeDatum {
  id: string;
  kind: string;
  label: string;
  url: string;
  weight: number;
}

interface GraphLink extends SimulationLinkDatum<GraphNode> {
  id: string;
  source: GraphNode | string;
  target: GraphNode | string;
}

interface GraphData {
  nodes: GraphNode[];
  edges: GraphLink[];
}

const key = 'outer-knowledge-graph';

export function Graph({ open, openTag }: {
  open: (url: string) => void;
  openTag: (id: string, title: string) => void;
}) {
  const palette = usePalette();
  const width = Math.min(useWindowDimensions().width, 830);
  const height = Math.max(560, width);
  const [data, setData] = useState<GraphData>();
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    setBusy(true);
    setFailed(false);
    void (async () => {
      try {
        const cached = await readPublicCache<GraphData>(key);
        if (abort.signal.aborted) return;
        if (cached) setData(cached);
        const fresh = await request<GraphData>('/api/knowledge-graph?limit=20', { signal: abort.signal });
        if (abort.signal.aborted) return;
        setData(fresh);
        void writePublicCache(key, fresh);
      } catch {
        if (!abort.signal.aborted) setFailed(true);
      } finally {
        if (!abort.signal.aborted) setBusy(false);
      }
    })();
    return () => abort.abort();
  }, [attempt]);

  const layout = useMemo(() => {
    if (!data) return;
    const nodes = data.nodes.slice(0, 150).map(node => ({ ...node }));
    const ids = new Set(nodes.map(node => node.id));
    const links = data.edges.filter(edge => ids.has(String(edge.source)) && ids.has(String(edge.target))).map(edge => ({ ...edge }));
    forceSimulation(nodes).stop()
      .force('links', forceLink<GraphNode, GraphLink>(links).id(node => node.id).distance(61))
      .force('charge', forceManyBody().strength(-46))
      .force('center', forceCenter(0, 0))
      .force('collision', forceCollide(14))
      .tick(100);
    const maxX = Math.max(1, ...nodes.map(node => Math.abs(node.x ?? 0)));
    const maxY = Math.max(1, ...nodes.map(node => Math.abs(node.y ?? 0)));
    const scale = Math.min((width - 55) / (maxX * 2), (height - 55) / (maxY * 2));
    for (const node of nodes) {
      node.x = (node.x ?? 0) * scale + width / 2;
      node.y = (node.y ?? 0) * scale + height / 2;
    }
    return { nodes, links };
  }, [data, height, width]);

  function openNode(node: GraphNode) {
    const url = fromSite(node.url);
    if (!url) return;
    const parsed = new URL(url);
    const tag = /^\/tags\/([1-9]\d*)(?:\/[^/]+)?$/.exec(parsed.pathname);
    if (tag) openTag(tag[1], node.label);
    else open(url);
  }

  if (!layout) return <Feedback loading={busy} message={failed ? t('暂时无法加载知识图谱', 'Couldn’t load the graph') : undefined}
    retry={failed ? () => setAttempt(value => value + 1) : undefined} />;

  return (
    <ScrollView contentContainerStyle={{ alignItems: 'center' }}>
      {failed && <Feedback message={t('正在显示本机图谱', 'Showing the saved graph')} retry={() => setAttempt(value => value + 1)} />}
      <Svg width={width} height={height} accessibilityLabel={t('知识图谱', 'Knowledge graph')}>
        {layout.links.map(edge => {
          const source = edge.source as GraphNode;
          const target = edge.target as GraphNode;
          return <Line key={edge.id} x1={source.x} y1={source.y} x2={target.x} y2={target.y} stroke={palette.line} strokeWidth={1} />;
        })}
        {layout.nodes.map(node => (
          <G key={node.id} accessibilityLabel={node.label} onPress={() => openNode(node)}>
            <Circle cx={node.x} cy={node.y} r={12} fill="transparent" />
            <Circle cx={node.x} cy={node.y} r={node.kind === 'tag' ? 5 : 4} fill={node.kind === 'tag' ? palette.accent : palette.secondary} />
            {(node.kind === 'tag' || layout.nodes.length <= 20) &&
              <SvgText x={node.x ?? 0} y={(node.y ?? 0) + 15} textAnchor="middle" fontSize={10} fill={palette.text}>
                {Array.from(node.label).slice(0, 14).join('')}
              </SvgText>}
          </G>
        ))}
      </Svg>
      <View style={{ padding: 12 }}>
        <Text style={{ color: palette.secondary }}>{t('点按节点打开内容', 'Tap a node to open its content')}</Text>
      </View>
    </ScrollView>
  );
}

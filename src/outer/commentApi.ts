import { siteOrigin } from '../navigation.ts';

export interface PublicationComment {
  id: number;
  parentId?: number;
  replyToAuthor?: string;
  author: string;
  authorId?: string;
  authorUid?: string;
  authorAvatar?: string;
  body: string;
  upVoteCount: number;
  downVoteCount: number;
  viewerVoteStatus: 'up' | 'down' | 'none';
  createdAt: string;
}

export interface CommentPage {
  items: PublicationComment[];
}

export interface CommentVote {
  upVotes: number;
  downVotes: number;
  voteStatus: PublicationComment['viewerVoteStatus'];
}

export type CommentOrder = 'hot' | 'newest';
export type CommentTarget = { id: string; kind: 'blog' | 'book' };
export type CommentRequest =
  | { action: 'viewer' }
  | { action: 'list'; target: CommentTarget; order: CommentOrder; page: number }
  | { action: 'create'; target: CommentTarget; body: string; reply?: Pick<PublicationComment, 'id' | 'parentId'> }
  | { action: 'edit'; id: number; body: string }
  | { action: 'delete'; id: number }
  | { action: 'vote'; id: number; value: 1 | -1; cancel: boolean };

export const commentPageSize = 15;
export const commentSessionDocument = `${siteOrigin}/robots.txt`;
const sessionPath = '/api/identity/v1/session';
const commentsPath = '/api/comments';

export function commentRequest(operation: CommentRequest): { path: string; method?: string; body?: object } {
  switch (operation.action) {
    case 'viewer':
      return { path: sessionPath };
    case 'list': {
      const { target, order, page } = operation;
      const query = new URLSearchParams({
        targetType: target.kind === 'blog' ? 'blog' : 'post', targetId: target.id,
        threaded: 'true', order, page: String(page), limit: String(commentPageSize),
      });
      return { path: `${commentsPath}?${query}` };
    }
    case 'create': {
      const { target, body, reply } = operation;
      return { method: 'POST', path: commentsPath, body: {
        targetType: target.kind === 'blog' ? 'blog' : 'post', targetId: Number(target.id), body,
        ...(reply && { parentId: reply.parentId || reply.id, replyToCommentId: reply.id }),
      } };
    }
    case 'edit':
      return { method: 'PUT', path: `${commentsPath}/${operation.id}`, body: { body: operation.body } };
    case 'delete':
      return { method: 'DELETE', path: `${commentsPath}/${operation.id}` };
    case 'vote':
      return { method: 'POST', path: '/api/votes', body: {
        objectType: 'comment', objectId: operation.id, value: operation.value, isCancel: operation.cancel,
      } };
  }
}

export function commentThreads(items: PublicationComment[]) {
  const replies = new Map<number, PublicationComment[]>();
  const roots: PublicationComment[] = [];
  for (const item of items) {
    if (item.parentId) {
      const group = replies.get(item.parentId) ?? [];
      group.push(item);
      replies.set(item.parentId, group);
    } else {
      roots.push(item);
    }
  }
  return roots.map(root => ({ root, replies: replies.get(root.id) ?? [] }));
}

// The same-origin browser session supplies its own cookies and CSRF proof.
// Only the account ID or the requested comment response crosses into the UI.
export function commentSessionScript(id: string, operation: CommentRequest) {
  const api = commentRequest(operation);
  return `
    if (location.href === ${JSON.stringify(commentSessionDocument)}) {
      (async () => {
        const id = ${JSON.stringify(id)};
        const api = ${JSON.stringify(api)};
        const viewerOnly = ${operation.action === 'viewer'};
        const send = (status, payload) => window.ReactNativeWebView.postMessage(JSON.stringify({ id, status, payload }));
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 12000);
        const fetchHere = (path, init) => fetch(path, {
          ...init, credentials: 'same-origin', redirect: 'error', cache: 'no-store', signal: controller.signal,
        });
        try {
          let response = await fetchHere(${JSON.stringify(sessionPath)});
          if (!response.ok) return send(response.status);
          let session = await response.json();
          if (session.status === 'restoring' && session.csrfToken) {
            const deviceId = localStorage.getItem('rinspace-device-id');
            response = await fetchHere(${JSON.stringify(sessionPath + '/refresh')}, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json', 'X-Rinspace-CSRF': session.csrfToken,
                ...(deviceId && { 'x-device-id': deviceId }),
              },
              body: JSON.stringify({ requestId: crypto.randomUUID() }),
            });
            if (!response.ok && response.status !== 409) return send(response.status);
            session = response.ok ? await response.json() : await (await fetchHere(${JSON.stringify(sessionPath)})).json();
          }
          if (session.status === 'anonymous' || session.status === 'revoked') {
            return viewerOnly ? send(200, null) : send(401);
          }
          if (session.status !== 'authenticated') return send(503);
          if (viewerOnly) return send(200, { id: session.user?.id });
          if (api.method && !session.csrfToken) return send(503);
          const deviceId = localStorage.getItem('rinspace-device-id');
          response = await fetchHere(api.path, {
            method: api.method || 'GET',
            headers: {
              Accept: 'application/json',
              ...(api.body && { 'Content-Type': 'application/json' }),
              ...(session.csrfToken && { 'X-Rinspace-CSRF': session.csrfToken }),
              ...(deviceId && { 'x-device-id': deviceId }),
            },
            ...(api.body && { body: JSON.stringify(api.body) }),
          });
          send(response.status, response.ok && response.status !== 204 ? await response.json() : undefined);
        } catch {
          send(0);
        } finally {
          clearTimeout(timeout);
        }
      })();
    }
    true;
  `;
}

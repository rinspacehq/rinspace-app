import { siteOrigin } from '../navigation.ts';
import { owner } from './writing.ts';
import type { WritingTarget } from './writing.ts';

// A fixed, inert same-origin document. It has no project files, embeds or site scripts.
export const sessionDocument = siteOrigin + '/robots.txt';
export const sessionMarker = '@rinspace/app-writer/session';
export const opaque = /^[a-zA-Z0-9_-]{43}$/;
export const bridgeName = 'rinspace.app.writer.v1';

type Bootstrap = { action: 'open' | 'switch' | 'logout'; actor: string; channel: string; ticket?: string; binding?: string };
export function sessionScript(args: Bootstrap) {
  return `(() => {
    if (window !== window.top || location.href !== ${JSON.stringify(sessionDocument)}) return;
    const {action,actor,channel,ticket,binding}=${JSON.stringify(args)};
    const send=(type, extra={})=>window.ReactNativeWebView.postMessage(JSON.stringify({
      bridge:${JSON.stringify(bridgeName)},channel,type,...extra
    }));
    const run=async()=>{
      const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),15000);
      try {
        const deviceId=localStorage.getItem('rinspace-device-id')||('browser-'+crypto.randomUUID());
        localStorage.setItem('rinspace-device-id',deviceId);
        const api=async(path='',csrf,body)=>{
          const response=await fetch('/api/identity/v1/'+(path||'session'),{
            cache:'no-store',redirect:'error',credentials:'same-origin',signal:controller.signal,
            ...(csrf?{method:'POST',headers:{'Content-Type':'application/json','X-Rinspace-CSRF':csrf,
              'x-device-id':deviceId},body:JSON.stringify(body)}:{})
          });
          if(!response.ok && !(path==='session/refresh'&&response.status===409))throw Error();
          return path ? null : response.json();
        };
        let s=await api();
        if(s.status==='restoring' && s.csrfToken){
          const key='rinspace-refresh-request-id';
          const requestId=localStorage.getItem(key)||('refresh-'+crypto.randomUUID());
          localStorage.setItem(key,requestId);
          await api('session/refresh',s.csrfToken,{requestId});
          s=await api();
          if(s.status==='authenticated')localStorage.removeItem(key);
        }
        if(action==='logout'||action==='switch'){
          if(s.status==='authenticated'&&s.user?.id===actor&&s.csrfToken){
            await api('session/logout',s.csrfToken,{requestId:crypto.randomUUID()});
            s=await api();
          }
          if(action==='logout'){
            if(s.status==='anonymous'||(s.status==='authenticated'&&s.user?.id!==actor))return send('ended');
            throw Error();
          }
        }
        if(s.status==='anonymous'&&ticket&&binding===s.editorBinding&&s.csrfToken){
          await api('editor-session/complete',s.csrfToken,{ticket});
          s=await api();
        }
        if(s.status==='authenticated' && s.user?.id && s.csrfToken)return send('session',{actor:s.user.id});
        if(s.status==='anonymous' && !ticket && s.editorBinding)return send('binding',{binding:s.editorBinding});
        throw Error();
      } finally { clearTimeout(timer); }
    };
    (navigator.locks?navigator.locks.request('rinspace-identity-refresh',run):run()).catch(()=>send('failed'));
  })(); true;`;
}

export function matchesProject(url: string, target: WritingTarget, channel: string) {
  try {
    const page = new URL(url);
    if (page.origin !== siteOrigin || page.username || page.password || page.pathname !== '/editor/') return false;
    const expected = { mode: 'managed', owner: owner(target.kind), repository: target.id, appWriter: channel, ref: 'main' };
    return Object.entries(expected).every(([key, value]) => {
      const values = page.searchParams.getAll(key);
      return values.length === 1 && values[0] === value;
    });
  } catch { return false; }
}

type Event =
  | { type: 'failed' | 'ended' | 'ready' | 'diverged' | 'editing' | 'published' | 'back' | 'invalid' }
  | { type: 'session'; actor: string }
  | { type: 'binding'; binding: string }
  | { type: 'saved'; request: number; state: 'local' | 'synced' | 'failed' | 'busy' };

export function editorEvent(sender: string, top: string, data: string, channel: string,
  actor: string, target?: WritingTarget): Event | undefined {
  if (!channel || data.length > 1024) return;
  const trusted = (url: string) => target ? matchesProject(url, target, channel) : url === sessionDocument;
  if (!trusted(top) || (sender !== siteOrigin && sender !== siteOrigin + '/' && !trusted(sender))) return;
  try {
    const packet = JSON.parse(data);
    if (packet?.bridge !== bridgeName || packet.channel !== channel) return;
    if (!target) {
      if (packet.type === 'binding' && typeof packet.binding === 'string' && opaque.test(packet.binding)) return packet;
      if (packet.type === 'session' && typeof packet.actor === 'string' && packet.actor.length > 0) return packet;
      if (packet.type === 'failed' || packet.type === 'ended') return packet;
      return;
    }
    if (packet.owner !== owner(target.kind) || packet.repository !== target.id) return;
    if (packet.type === 'invalid') return packet;
    if (packet.actor !== actor) return;
    if (packet.type === 'ready' || packet.type === 'diverged' || packet.type === 'editing' || packet.type === 'back' || packet.type === 'published') return packet;
    if (packet.type === 'saved' && Number.isSafeInteger(packet.request) &&
      ['local', 'synced', 'failed', 'busy'].includes(packet.state)) return packet;
  } catch { /* Ignore unrelated frames. */ }
}

export function saveScript(channel: string, request: number, leaving: boolean) {
  return `if(window===window.top && location.origin===${JSON.stringify(siteOrigin)} && location.pathname==='/editor/'){
    window.dispatchEvent(new CustomEvent(${JSON.stringify(bridgeName)},{
      detail:${JSON.stringify({ channel, request, leaving })}}));
  } true;`;
}

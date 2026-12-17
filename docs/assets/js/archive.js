import { QueryClient } from '@tanstack/react-query';
// One in-memory cache per signed-in document. Never persist protected articles.
export const archive = new QueryClient({defaultOptions:{queries:{retry:false,staleTime:60_000,gcTime:300_000}}});
const indexKey = ['archive'];
export async function refreshIndex() {
  await archive.cancelQueries({queryKey:indexKey});
  const fresh = await archive.fetchQuery({queryKey:indexKey,staleTime:0,queryFn:()=>requestIndex()});
  archive.removeQueries({queryKey:['body']});
  document.dispatchEvent(new Event('archive-updated'));
  return fresh;
}

export function loadIndex() {
  return archive.fetchQuery({queryKey:indexKey,queryFn:()=>{
    const early = window.__rfnIndexRequest;
    window.__rfnIndexRequest = null;
    return requestIndex(early);
  }});
}

export function checkResponse(response) {
  if (response.ok) return;
  if (response.status === 401 || response.status === 428) {
    archive.clear();
    try { sessionStorage.removeItem('rfn.site'); } catch {}
    const next=encodeURIComponent(location.pathname+location.search+location.hash);
    const target=response.status===428?'/account/password.html':'/login.html';
    location.replace(target+'?next='+next);
  }
  throw new Error('HTTP '+response.status);
}

function requestIndex(preload) {
  return (preload || fetch('/data/index.node.js', {
    cache:'no-store', signal:AbortSignal.timeout(15000)
  }))
    .then((response) => {
      checkResponse(response);
      return response.json();
    })
    .then((index) => {
      if (!Array.isArray(index.experience) || !index.taxonomy) throw new TypeError('索引格式不正确');
      // Stable display numbers: order of publication, oldest = 1.
      [...index.experience].sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.id.localeCompare(b.id))
        .forEach((entry, i) => { entry.no = i + 1; });
      index.byId = new Map([...index.experience, ...index.projects].map((entry) => [entry.id, entry]));
      return index;
    });
}


// Mutations also affect open tabs. Only broadcast an invalidation token.
function invalidateArchive() {
  archive.clear();
  document.dispatchEvent(new Event('archive-updated'));
}
export function contentChanged() {
  invalidateArchive();
  try { localStorage.setItem('rfn.changed',String(Date.now())); } catch {}
}
addEventListener('storage', event => {
  if (event.key === 'rfn.changed') invalidateArchive();
});

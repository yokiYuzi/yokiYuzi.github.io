// GitHub can finish a deployment before a reader's edge cache serves the new page.
// Use the article timestamp, so a newer deployment of a different post is fine.
export function matchesCatalog(post, rows) {
  return Array.isArray(rows) && rows.some(row =>
    row.path === post.path && row.updatedAt === post.updatedAt);
}

export async function verifyPublication(post) {
  const options = {cache:'no-store', signal:AbortSignal.timeout(10000)};
  if (!post.path || (!post.hidden && !post.updatedAt)) {
    // Compatibility with receipts from before article versions were available.
    const revision = await fetch('/revision.txt',options);
    return revision.ok && (await revision.text()).trim() === post.sha;
  }
  const section = post.path.split('/')[1];
  const catalog = await fetch('/'+section+'/posts.json',options);
  if (!catalog.ok) return false;
  const rows = await catalog.json();
  if (post.hidden) {
    if (!Array.isArray(rows) || rows.some(row => row.path === post.path)) return false;
    const response = await fetch(post.path,{...options,method:'HEAD'});
    return response.status === 404 || response.status === 410;
  }
  if (!matchesCatalog(post,rows)) return false;
  const article = await fetch(post.path+'?v='+Date.parse(post.updatedAt),options);
  if (!article.ok) return false;
  const head = (await article.text()).split('</head>',1)[0];
  return head.includes('<meta property="article:modified_time" content="'+post.updatedAt+'">');
}

export async function monitorPublication(post, workflow, checking, wait) {
  let verifying = false;
  for (let i=0; i<45; ++i) {
    if (i) await wait();
    try {
      if (!verifying) {
        const result = await workflow(post.sha);
        if (result === 'failed') return 'failed';
        if (result !== 'published' && result !== 'cancelled') continue;
        verifying = true;
        checking(result);
      }
      if (await verifyPublication(post)) return 'published';
    } catch (error) {
      // Retry temporary outages and stale responses without submitting a second commit.
      if (error.status === 401 || error.status === 403) throw error;
    }
  }
  return verifying ? 'unverified' : 'pending';
}

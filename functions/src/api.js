import {check, Problem} from './common.js';
import {comments} from './comments.js';
import {posts,drafts} from './posts.js';

export async function dispatch(context, route, body) {
  const {actor,store,manifest,repository} = context;
  check(typeof body === 'object' && body && !Array.isArray(body),'Invalid request.');
  if (route === 'session') return {user:actor.uid ? {uid:actor.uid,name:actor.name,owner:actor.owner} : null};
  const [group,action] = route.split('/');
  if (group === 'comments') return comments(store,manifest,actor,action,body);
  check(actor.uid && actor.owner, 'Author access required.', actor.uid ? 403 : 401);
  if (group === 'drafts') return drafts(store,action,body);
  if (group === 'posts') return posts(repository(),store,action,body);
  throw new Problem(404,'Unknown endpoint.');
}

export function asError(error) {
  if (error instanceof Problem) return {status:error.status, error:error.message, retryAfter:error.retryAfter};
  return {status:500,error:'The request failed. Please try again.'};
}

import {createHmac} from 'node:crypto';
import {initializeApp} from 'firebase-admin/app';
import {getDatabase} from 'firebase-admin/database';
import {getAuth} from 'firebase-admin/auth';
import {onRequest} from 'firebase-functions/v2/https';
import {defineSecret} from 'firebase-functions/params';
import {githubRepository} from './github.js';
import {firebaseStore} from './store.js';
import {check,Problem,site} from './common.js';
import {asError,dispatch} from './api.js';

initializeApp();
// Firebase supplies non-secret .env values during discovery and at runtime.
// A comments-only deployment should never require a repository credential.
const {GITHUB_APP_ID:appId, GITHUB_INSTALLATION_ID:installationId} = process.env;
const publishing = !!(appId || installationId);
if (publishing && ![appId,installationId].every(id => /^[1-9]\d*$/.test(id || ''))) {
  throw Error('Publishing requires both GitHub App and installation IDs.');
}
const privateKey = publishing ? defineSecret('GITHUB_PRIVATE_KEY') : null;
const ownerId = publishing ? process.env.OWNER_UID || null : null;
const salt = defineSecret('COMMENT_SALT');
let catalog, expires = 0;
async function manifest() {
  if (expires <= Date.now()) {
    const response = await fetch(site+'/articles.json',{signal:AbortSignal.timeout(8000)});
    check(response.ok,'Article list unavailable.',503);
    catalog = await response.json();
    expires = Date.now()+30000;
  }
  return catalog;
}

async function identify(req) {
  const token = req.get('authorization');
  let name = null, uid = null;
  if (token) {
    check(/^Bearer [^ ]+$/.test(token),'Invalid authorization.',401);
    try {
      const claims = await getAuth().verifyIdToken(token.slice(7),true);
      check(claims.firebase.sign_in_provider === 'github.com','Use GitHub to sign in.',401);
      uid = claims.uid;
      name = String(claims.name || 'Member').trim().slice(0,40) || 'Member';
    } catch { throw new Problem(401,'Please sign in again.'); }
  }
  const rateKey = createHmac('sha256',salt.value()).update(uid ? 'uid:'+uid : 'ip:'+req.ip).digest('hex');
  return {uid,name,ownerId,owner:!!ownerId && uid === ownerId, rateKey};
}

export const api = onRequest({
  region:'us-central1',maxInstances:1,timeoutSeconds:60,cors:[site],
  invoker:process.env.PRIVATE_ROLLOUT === 'true' ? 'private' : 'public',
  secrets:privateKey ? [privateKey,salt] : [salt]
}, async (req,res) => {
  res.set('Cache-Control','private, no-store');
  try {
    check(req.method === 'POST' && req.is('application/json'), 'Use JSON POST.',405);
    check(!req.get('origin') || req.get('origin') === site,'Origin denied.',403);
    const route = req.path.replace(/^\//,'');
    check(req.rawBody.length <= (route === 'drafts/upload' ? 10000000 : route.startsWith('comments/') ? 16000 : 1800000),
      'Request too large.',413);
    const actor = await identify(req);
    const repository = () => {
      check(privateKey && actor.owner, 'Author access required.',403);
      return githubRepository({appId,installationId,privateKey:privateKey.value()});
    };
    const result = await dispatch({actor, store:firebaseStore(getDatabase()), manifest,repository},route,req.body);
    res.json(result);
  } catch (error) {
    if (!(error instanceof Problem)) console.error('API request failed',req.path,error.name,error.code);
    const result = asError(error);
    res.status(result.status).json(result);
  }
});

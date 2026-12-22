export class Problem extends Error {
  constructor(status, message, retryAfter) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export function check(condition, message, status = 400) {
  if (!condition) throw new Problem(status, message);
}

export function field(value, limit, required = false) {
  check(typeof value === 'string' && value.length <= limit && (!required || value.trim()),
    'Invalid or missing text (limit ' + limit + ').');
  return value.trim();
}
export const articlePattern = /^(blog|column)-([a-z0-9]+(?:-[a-z0-9]+)*)$/;
export const keyPattern = /^[a-zA-Z0-9_-]{1,128}$/;
export const site = 'https://yokiyuzi.github.io';
